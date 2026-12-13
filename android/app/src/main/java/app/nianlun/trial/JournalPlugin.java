package app.nianlun.trial;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

@CapacitorPlugin(name = "NianlunJournal")
public class JournalPlugin extends Plugin {
    private JournalDatabase database;
    private volatile String pendingDocument;

    @Override public void load() {
        database = new JournalDatabase(getContext().getApplicationContext(), "nianlun.db");
    }

    @PluginMethod public void read(PluginCall call) {
        try {
            JSONObject result = database.read(call.getObject("initial"), Boolean.TRUE.equals(call.getBoolean("recovery")));
            JSObject reply = JSObject.fromJSONObject(result);
            // A fast first read may finish before the WebView has attached
            // the reply channel for the new page. Queue behind that event,
            // then serialize large results on the plugin thread, off the UI.
            getBridge().executeOnMainThread(() -> execute(() -> call.resolve(reply)));
        } catch (Exception error) {
            call.reject("无法读取本机手记，请勿卸载或清除数据");
        }
    }

    @PluginMethod public void commit(PluginCall call) {
        try {
            boolean ok = database.commit(call.getData());
            call.resolve(new JSObject().put("ok", ok));
        } catch (Exception error) {
            call.reject("本机写入失败，请检查可用空间后重试");
        }
    }

    @PluginMethod public void saveDocument(PluginCall call) {
        String text = call.getString("text");
        if (text == null || pendingDocument != null) {
            call.reject("请等待上一次导出完成");
            return;
        }
        // Keep the large payload out of Android's saved activity state.
        call.getData().remove("text");
        pendingDocument = text;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/json")
            .putExtra(Intent.EXTRA_TITLE, call.getString("filename", "nianlun.json"));
        try {
            startActivityForResult(call, intent, "onCreateDocument");
        } catch (RuntimeException error) {
            pendingDocument = null;
            call.reject("无法打开系统文件选择器");
        }
    }

    @ActivityCallback private void onCreateDocument(PluginCall call, ActivityResult result) {
        String text = pendingDocument;
        pendingDocument = null;
        if (call == null) return;
        Intent data = result.getData();
        Uri uri = data == null ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }
        if (text == null || !"content".equals(uri.getScheme())) {
            call.reject("导出已中断，请重新选择文件");
            return;
        }
        execute(() -> {
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException();
                out.write(text.getBytes(StandardCharsets.UTF_8));
            } catch (IOException | RuntimeException error) {
                call.reject("写入文件失败，请重新选择保存位置");
                return;
            }
            call.resolve(new JSObject().put("saved", true));
        });
    }

    @Override protected void handleOnDestroy() {
        if (database != null) database.close();
        pendingDocument = null;
    }
}
