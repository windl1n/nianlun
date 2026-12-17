package app.nianlun.trial;

import android.os.Build;
import android.security.NetworkSecurityPolicy;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.HttpUrl;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import okhttp3.ResponseBody;

/** A dedicated, cancellable WebDAV client. No WebView cookies, redirects or shared HTTP cache. */
@CapacitorPlugin(name = "NianlunWebDAV", permissions = {
    @Permission(alias = "lan", strings = {"android.permission.ACCESS_LOCAL_NETWORK"})
})
public final class WebDavPlugin extends Plugin {
    private static final int MAX_FILE = 64 * 1024 * 1024;
    private final Map<String, Call> pending = new ConcurrentHashMap<>();
    private final OkHttpClient client = new OkHttpClient.Builder()
        .followRedirects(false)
        .followSslRedirects(false)
        // Retry stale pooled connections after device network changes.
        .retryOnConnectionFailure(true)
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(120, TimeUnit.SECONDS)
        .callTimeout(120, TimeUnit.SECONDS)
        .build();

    @PluginMethod public void networkStatus(PluginCall call) {
        boolean required = Build.VERSION.SDK_INT >= 37;
        call.resolve(new JSObject().put("required", required)
            .put("granted", !required || getPermissionState("lan") == PermissionState.GRANTED));
    }

    static Request buildRequest(String url, String method, JSObject headers, String body) {
        HttpUrl target = HttpUrl.get(url);
        boolean localTest = BuildConfig.DEBUG && target.host().equals("127.0.0.1") &&
            NetworkSecurityPolicy.getInstance().isCleartextTrafficPermitted(target.host());
        if ((!target.isHttps() && !localTest) || !target.username().isEmpty() ||
                !target.password().isEmpty() || target.query() != null || target.fragment() != null)
            throw new IllegalArgumentException();
        String authorization = headers.getString("authorization");
        if (authorization == null || !authorization.matches("Basic [a-zA-Z0-9+/=]+"))
            throw new IllegalArgumentException();
        Request.Builder builder = new Request.Builder().url(target)
            .header("Authorization", authorization).header("Cache-Control", "no-store");
        RequestBody data = null;
        switch (method) {
            case "PROPFIND":
                String depth = headers.getString("depth");
                if (!"0".equals(depth) && !"1".equals(depth)) throw new IllegalArgumentException();
                builder.header("Depth", depth);
                data = RequestBody.create(body, MediaType.get("application/xml; charset=utf-8"));
                break;
            case "PUT":
                String match = headers.getString("if-match");
                if (match != null) builder.header("If-Match", match);
                else if ("*".equals(headers.getString("if-none-match"))) builder.header("If-None-Match", "*");
                else throw new IllegalArgumentException();
                data = RequestBody.create(body, MediaType.get("application/json"));
                if (body.getBytes(StandardCharsets.UTF_8).length > MAX_FILE) throw new IllegalArgumentException();
                break;
            case "GET":
            case "MKCOL":
                break;
            default:
                throw new IllegalArgumentException();
        }
        return builder.method(method, data).build();
    }

    static String readBody(ResponseBody body, int limit) throws IOException {
        if (body.contentLength() > limit || body.source().request(limit + 1L))
            throw new IllegalArgumentException();
        return StandardCharsets.UTF_8.newDecoder()
            .decode(ByteBuffer.wrap(body.source().readByteArray())).toString();
    }

    @PluginMethod public void request(PluginCall call) {
        String id = call.getString("id");
        String method = call.getString("method");
        try {
            Request request = buildRequest(call.getString("url"), method, call.getObject("headers"),
                call.getString("body"));
            Call task = client.newCall(request);
            if (pending.putIfAbsent(id, task) != null) throw new IllegalArgumentException();
            task.enqueue(new Callback() {
                @Override public void onFailure(Call task, IOException failure) {
                    pending.remove(id);
                    call.reject("network");
                }

                @Override public void onResponse(Call task, Response response) {
                    try (Response result = response) {
                        int limit = "GET".equals(method) ? MAX_FILE : "PROPFIND".equals(method) ? 1024 * 1024 : 64000;
                        String text = result.isSuccessful() ? readBody(result.body(), limit) : "";
                        call.resolve(new JSObject().put("status", result.code()).put("text", text)
                            .put("etag", result.header("ETag", "")));
                    } catch (IllegalArgumentException | CharacterCodingException ignored) {
                        call.reject("invalid");
                    } catch (IOException failure) {
                        call.reject("network");
                    } finally {
                        pending.remove(id);
                    }
                }
            });
        } catch (Exception ignored) {
            call.reject("invalid");
        }
    }

    @PluginMethod public void cancel(PluginCall call) {
        Call task = pending.get(call.getString("id", ""));
        if (task != null) task.cancel();
        call.resolve();
    }

    @Override protected void handleOnDestroy() {
        client.dispatcher().cancelAll();
    }
}
