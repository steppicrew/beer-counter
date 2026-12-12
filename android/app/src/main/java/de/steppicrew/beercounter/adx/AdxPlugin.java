package de.steppicrew.beercounter.adx;

import android.content.Intent;
import android.util.Log;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import de.steppicrew.adx.AdxAttr;
import de.steppicrew.adx.AdxConnectRequest;
import de.steppicrew.adx.AdxKind;
import de.steppicrew.adx.AdxOp;
import de.steppicrew.adx.AdxStreamProposal;
import de.steppicrew.adx.AdxSub;
import de.steppicrew.adx.AdxUnit;
import de.steppicrew.adx.AdxUpsert;
import de.steppicrew.adx.sender.AdxReceiverInfo;
import de.steppicrew.adx.sender.AdxSender;
import de.steppicrew.adx.sender.AdxTargetStatus;

/**
 * Sends the owner's drinks to other apps on the phone (ADX, App Data Exchange).
 *
 * A thin bridge: which drinks become which events is decided by the page
 * (src/lib/adx.ts). The library keeps a persistent outbox per receiver and
 * delivers it with WorkManager, so an op enqueued here survives the app
 * being closed. Its calls touch SQLite, so they run on their own thread.
 */
@CapacitorPlugin(name = "Adx")
public class AdxPlugin extends Plugin {

    private static final String TAG = "BeerCounter";

    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private AdxSender sender() {
        return AdxSender.getInstance(getContext());
    }

    /** Installed apps that accept ADX data. */
    @PluginMethod
    public void receivers(PluginCall call) {
        io.execute(() -> {
            JSArray list = new JSArray();
            for (AdxReceiverInfo info : sender().discoverReceivers()) {
                JSObject o = new JSObject();
                o.put("packageName", info.getPackageName());
                o.put("label", info.getLabel());
                o.put("supported", info.getVersion() != null);
                list.put(o);
            }
            JSObject ret = new JSObject();
            ret.put("receivers", list);
            call.resolve(ret);
        });
    }

    /** Every receiver this app was ever connected to, with its state. */
    @PluginMethod
    public void targets(PluginCall call) {
        io.execute(() -> {
            JSArray list = new JSArray();
            for (AdxTargetStatus status : sender().targets()) list.put(toJs(status));
            JSObject ret = new JSObject();
            ret.put("targets", list);
            call.resolve(ret);
        });
    }

    /**
     * Opens the receiver's approval screen. Resolves with the target's state
     * once the user has answered there.
     */
    @PluginMethod
    public void connect(PluginCall call) {
        String target = call.getString("target");
        JSArray streams = call.getArray("streams");
        if (target == null || streams == null) {
            call.reject("target and streams are required");
            return;
        }
        try {
            AdxConnectRequest request = new AdxConnectRequest(
                call.getString("appLabel", "Beer Counter"), proposals(streams));
            Intent intent = sender().connectIntent(target, request);
            startActivityForResult(call, intent, "connectResult");
        } catch (Exception e) {
            Log.w(TAG, "ADX connect failed", e);
            call.reject("connect failed: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void connectResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String target = call.getString("target");
        io.execute(() -> call.resolve(toJs(
            sender().onConnectResult(target, result.getResultCode(), result.getData()))));
    }

    /** Puts ops into the outbox of every connected receiver. */
    @PluginMethod
    public void enqueue(PluginCall call) {
        JSArray ops = call.getArray("ops");
        if (ops == null) {
            call.reject("ops is required");
            return;
        }
        io.execute(() -> {
            int queued = 0;
            try {
                for (int i = 0; i < ops.length(); i++) queued += sender().enqueue(toOp(ops.getJSONObject(i)));
            } catch (Exception e) {
                // One bad op must not stall the rest: log ids only, never values.
                Log.w(TAG, "ADX enqueue failed after " + queued, e);
                call.reject("enqueue failed: " + e.getMessage());
                return;
            }
            JSObject ret = new JSObject();
            ret.put("queued", queued);
            call.resolve(ret);
        });
    }

    /**
     * Queues the owner's earlier drinks for one receiver, on the user's
     * request after a connect. Upserts go out marked as backfill, with their
     * normal ids and revs, so a repeat is answered DUPLICATE. Only streams
     * the receiver accepted are queued; resolves with how many were.
     */
    @PluginMethod
    public void backfill(PluginCall call) {
        String target = call.getString("target");
        JSArray ops = call.getArray("ops");
        if (target == null || ops == null) {
            call.reject("target and ops are required");
            return;
        }
        io.execute(() -> {
            List<AdxOp> list = new ArrayList<>();
            int queued;
            try {
                for (int i = 0; i < ops.length(); i++) list.add(toOp(ops.getJSONObject(i)));
                queued = sender().enqueueBackfill(target, list);
            } catch (Exception e) {
                Log.w(TAG, "ADX backfill failed", e);
                call.reject("backfill failed: " + e.getMessage());
                return;
            }
            JSObject ret = new JSObject();
            ret.put("queued", queued);
            call.resolve(ret);
        });
    }

    /**
     * Sends a stream's sub labels again after a rename, without a new
     * approval. Receivers that never accepted the stream are skipped.
     */
    @PluginMethod
    public void describe(PluginCall call) {
        JSObject stream = call.getObject("stream");
        if (stream == null) {
            call.reject("stream is required");
            return;
        }
        io.execute(() -> {
            JSObject ret = new JSObject();
            try {
                ret.put("queued", sender().describe(proposal(stream)));
            } catch (Exception e) {
                Log.w(TAG, "ADX describe failed", e);
                call.reject("describe failed: " + e.getMessage());
                return;
            }
            call.resolve(ret);
        });
    }

    /** The "Log to …" off switch. */
    @PluginMethod
    public void disconnect(PluginCall call) {
        String target = call.getString("target");
        if (target == null) {
            call.reject("target is required");
            return;
        }
        io.execute(() -> {
            sender().disconnect(target);
            call.resolve(toJs(sender().status(target)));
        });
    }

    /** Retries right away, after the user fixed what paused delivery. */
    @PluginMethod
    public void sendNow(PluginCall call) {
        String target = call.getString("target");
        if (target == null) {
            call.reject("target is required");
            return;
        }
        io.execute(() -> {
            sender().sendNow(target);
            call.resolve(toJs(sender().status(target)));
        });
    }

    private static List<AdxStreamProposal> proposals(JSArray streams) throws JSONException {
        List<AdxStreamProposal> out = new ArrayList<>();
        for (int i = 0; i < streams.length(); i++) out.add(proposal(streams.getJSONObject(i)));
        return out;
    }

    /** {key, name, subs?: [{key, label?, attrs?}], attrs?: [key]}. */
    private static AdxStreamProposal proposal(JSONObject s) throws JSONException {
        List<AdxSub> subs = new ArrayList<>();
        JSONArray subArray = s.optJSONArray("subs");
        if (subArray != null) {
            for (int i = 0; i < subArray.length(); i++) {
                JSONObject sub = subArray.getJSONObject(i);
                subs.add(new AdxSub(sub.getString("key"),
                    sub.has("label") ? sub.getString("label") : null, values(sub.optJSONObject("attrs"))));
            }
        }
        List<AdxAttr> attrs = new ArrayList<>();
        JSONArray attrArray = s.optJSONArray("attrs");
        if (attrArray != null) for (int i = 0; i < attrArray.length(); i++) attrs.add(new AdxAttr(attrArray.getString(i)));
        return new AdxStreamProposal(s.getString("key"), s.getString("name"),
            AdxKind.COUNTER.getWire(), AdxUnit.COUNT.getWire(), subs, attrs);
    }

    /** Attr values as the library takes them: whole numbers as Long. */
    private static Map<String, Object> values(JSONObject attrs) throws JSONException {
        Map<String, Object> out = new HashMap<>();
        if (attrs == null) return out;
        for (Iterator<String> keys = attrs.keys(); keys.hasNext(); ) {
            String key = keys.next();
            Object v = attrs.get(key);
            if (v instanceof Integer || v instanceof Long) out.put(key, ((Number) v).longValue());
            else if (v instanceof Number) out.put(key, ((Number) v).doubleValue());
            else out.put(key, String.valueOf(v));
        }
        return out;
    }

    /**
     * {op: "upsert", stream, id, rev, at (epoch ms), sub?, attrs?} or
     * {op: "delete", stream, id, rev}. Every upsert is one drink: value 1.
     */
    private static AdxOp toOp(JSONObject o) throws JSONException {
        String stream = o.getString("stream");
        String id = o.getString("id");
        long rev = o.getLong("rev");
        if ("delete".equals(o.getString("op"))) return AdxOp.delete(stream, id, rev);
        AdxUpsert.Builder b = AdxOp.upsert(
                stream, id, rev, Instant.ofEpochMilli(o.getLong("at")), ZoneId.systemDefault())
            .value(1L);
        if (o.has("sub")) b.sub(o.getString("sub"));
        JSONObject attrs = o.optJSONObject("attrs");
        if (attrs != null) {
            for (Iterator<String> keys = attrs.keys(); keys.hasNext(); ) {
                String key = keys.next();
                Object v = attrs.get(key);
                if (v instanceof Integer || v instanceof Long) b.attr(key, ((Number) v).longValue());
                else if (v instanceof Number) b.attr(key, ((Number) v).doubleValue());
                else b.attr(key, String.valueOf(v));
            }
        }
        return b.build();
    }

    private static JSObject toJs(AdxTargetStatus status) {
        JSObject o = new JSObject();
        o.put("packageName", status.getPackageName());
        o.put("label", status.getLabel());
        o.put("state", status.getState().name());
        o.put("acceptedStreams", new JSArray(status.getAcceptedStreams()));
        o.put("pausedStreams", new JSArray(status.getPausedStreams()));
        o.put("queued", status.getQueued());
        return o;
    }
}
