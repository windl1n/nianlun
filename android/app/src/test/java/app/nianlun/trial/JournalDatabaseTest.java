package app.nianlun.trial;

import static org.junit.Assert.*;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.SQLiteMode;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
@SQLiteMode(SQLiteMode.Mode.NATIVE)
public class JournalDatabaseTest {
    private JournalDatabase db;
    private static final String FILE = "test-journal.db";
    private static JSONObject head(int revision) throws JSONException {
        return new JSONObject().put("revision", revision).put("actor", "abc");
    }
    private static JSONObject write(int expected, boolean replace, String... keys) throws JSONException {
        JSONArray rows = new JSONArray();
        for (String key : keys) {
            JSONObject row = new JSONObject().put("key", key).put("min", 20);
            rows.put(row);
        }
        return new JSONObject().put("expected", expected).put("head", head(expected + 1))
            .put("updates", rows).put("replace", replace);
    }
    @Before public void open() throws Exception {
        db = new JournalDatabase(RuntimeEnvironment.getApplication(), FILE);
        db.read(head(0), false);
    }
    @After public void close() {
        db.close();
        RuntimeEnvironment.getApplication().deleteDatabase(FILE);
    }
    @Test public void persistsThroughReopenAndRejectsStaleWriter() throws Exception {
        assertTrue(db.commit(write(0, false, "entry/a")));
        assertFalse(db.commit(write(0, false, "entry/b")));
        assertTrue(db.commit(write(1, false, "entry/b")));
        db.close();
        open();
        JSONObject result = db.read(null, false);
        JSONArray rows = result.getJSONArray("rows");
        assertEquals(2, result.getJSONObject("head").getInt("revision"));
        assertEquals(2, rows.length());
        assertEquals(40, rows.getJSONObject(0).getInt("min") + rows.getJSONObject(1).getInt("min"));
    }
    @Test public void replacementAndCheckpointRollBackTogether() throws Exception {
        db.commit(write(0, false, "original"));
        db.commit(write(1, true, "new"));
        assertThrows(JSONException.class, () -> db.commit(write(2, true, "partial", null)));
        assertEquals("original", db.read(null, true).getJSONArray("rows").getJSONObject(0).getString("key"));
        assertEquals("new", db.read(null, false).getJSONArray("rows").getJSONObject(0).getString("key"));
        assertEquals(2, db.read(null, false).getJSONObject("head").getInt("revision"));
    }
}
