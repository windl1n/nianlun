package app.nianlun.trial;

import static org.junit.Assert.*;
import com.getcapacitor.JSObject;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.StandardCharsets;
import okhttp3.Request;
import okhttp3.ResponseBody;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class WebDavPluginTest {
    private static final String URL = "https://files.example.test/dav/";
    private static JSObject headers() {
        return new JSObject().put("authorization", "Basic dGVzdDp0ZXN0");
    }

    @Test public void onlySendsWebDavHeadersAndRequiresConditionalWrites() {
        Request list = WebDavPlugin.buildRequest(URL, "PROPFIND",
            headers().put("depth", "1").put("cookie", "not-forwarded"), "<propfind/>");
        assertEquals("PROPFIND", list.method());
        assertEquals("1", list.header("Depth"));
        assertNull(list.header("Cookie"));
        assertEquals("no-store", list.header("Cache-Control"));
        assertEquals("Basic dGVzdDp0ZXN0", list.header("Authorization"));
        assertEquals("*", WebDavPlugin.buildRequest(URL, "PUT",
            headers().put("if-none-match", "*"), "{}").header("If-None-Match"));
        assertEquals("\"tag\"", WebDavPlugin.buildRequest(URL, "PUT",
            headers().put("if-match", "\"tag\""), "{}").header("If-Match"));
        assertThrows(IllegalArgumentException.class, () -> WebDavPlugin.buildRequest(URL, "PUT", headers(), "{}"));
        assertThrows(IllegalArgumentException.class, () -> WebDavPlugin.buildRequest(URL, "PROPFIND",
            headers().put("depth", "infinity"), "<propfind/>"));
        assertThrows(IllegalArgumentException.class, () -> WebDavPlugin.buildRequest(URL, "DELETE", headers(), null));
    }

    @Test public void rejectsUnsafeTargets() {
        for (String url : new String[]{"http://example.test/", "https://test:p@example.test/",
                URL + "?token=example", URL + "#fragment"}) {
            assertThrows(IllegalArgumentException.class,
                () -> WebDavPlugin.buildRequest(url, "GET", headers(), null));
        }
    }

    @Test public void rejectsBrokenUtf8AndLimitsBytesBeforeDecoding() throws Exception {
        byte[] data = "年轮".getBytes(StandardCharsets.UTF_8);
        assertEquals("年轮", WebDavPlugin.readBody(ResponseBody.create(data, null), data.length));
        assertThrows(IllegalArgumentException.class,
            () -> WebDavPlugin.readBody(ResponseBody.create(data, null), data.length - 1));
        assertThrows(CharacterCodingException.class,
            () -> WebDavPlugin.readBody(ResponseBody.create(new byte[]{(byte)0xff}, null), 10));
    }
}
