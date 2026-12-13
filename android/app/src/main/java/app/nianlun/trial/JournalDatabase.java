package app.nianlun.trial;

import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import android.database.sqlite.SQLiteStatement;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Only this class owns SQL. The bridge never accepts SQL, table names or paths. */
final class JournalDatabase extends SQLiteOpenHelper {
    JournalDatabase(Context context, String filename) {
        super(context, filename, null, 1);
    }

    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE metadata (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE journal (id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)");
        db.execSQL("CREATE TABLE recovery (id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)");
    }

    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException("Missing journal migration");
    }

    private JSONObject readHead(SQLiteDatabase db) throws JSONException {
        try (Cursor cursor = db.rawQuery("SELECT value FROM metadata WHERE id=1", null)) {
            return cursor.moveToFirst() ? new JSONObject(cursor.getString(0)) : null;
        }
    }

    JSONObject read(JSONObject initial, boolean recovery) throws JSONException {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            JSONObject head = readHead(db);
            if (head == null) {
                if (initial == null || initial.getLong("revision") != 0) throw new JSONException("Initial version required");
                db.execSQL("INSERT INTO metadata VALUES(1,?)", new Object[]{initial.toString()});
                head = initial;
            }
            JSONArray rows = new JSONArray();
            String sql = recovery ? "SELECT value FROM recovery ORDER BY id" : "SELECT value FROM journal ORDER BY id";
            try (Cursor cursor = db.rawQuery(sql, null)) {
                while (cursor.moveToNext()) rows.put(new JSONObject(cursor.getString(0)));
            }
            JSONObject result = new JSONObject().put("head", head).put("rows", rows);
            db.setTransactionSuccessful();
            return result;
        } finally {
            db.endTransaction();
        }
    }

    boolean commit(JSONObject request) throws JSONException {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            JSONObject head = readHead(db);
            long expected = request.getLong("expected");
            if (head == null || head.getLong("revision") != expected) return false;
            JSONObject next = request.getJSONObject("head");
            if (next.getLong("revision") != expected + 1) throw new JSONException("Invalid revision");
            if (request.getBoolean("replace")) {
                db.execSQL("DELETE FROM recovery");
                db.execSQL("INSERT INTO recovery SELECT * FROM journal");
                db.execSQL("DELETE FROM journal");
            }
            JSONArray updates = request.getJSONArray("updates");
            try (SQLiteStatement insert = db.compileStatement("INSERT OR REPLACE INTO journal VALUES(?,?)")) {
                for (int i = 0; i < updates.length(); i++) {
                    JSONObject row = updates.getJSONObject(i);
                    insert.bindString(1, row.getString("key"));
                    insert.bindString(2, row.toString());
                    insert.executeInsert();
                }
            }
            db.execSQL("UPDATE metadata SET value=? WHERE id=1", new Object[]{next.toString()});
            db.setTransactionSuccessful();
            return true;
        } finally {
            db.endTransaction();
        }
    }
}
