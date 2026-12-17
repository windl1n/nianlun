package app.nianlun.trial;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** The key stays in the app's Android Keystore across signed upgrades.
 * Only the authenticated ciphertext and IV go into local SQLite metadata. */
@CapacitorPlugin(name = "NianlunCredentials")
public final class SyncCredentialsPlugin extends Plugin {
    // Keep the original alias across upgrades. Authenticated context separates services.
    private static final String ALIAS = "nianlun.s3.v1";
    private static final String STORE = "AndroidKeyStore";

    private static SecretKey key(boolean create) throws Exception {
        KeyStore store = KeyStore.getInstance(STORE);
        store.load(null);
        SecretKey current = (SecretKey) store.getKey(ALIAS, null);
        if (current != null || !create) return current;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build());
        return generator.generateKey();
    }

    @PluginMethod public void seal(PluginCall call) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            cipher.updateAAD(call.getString("context").getBytes(StandardCharsets.UTF_8));
            byte[] data = cipher.doFinal(call.getString("plaintext").getBytes(StandardCharsets.UTF_8));
            call.resolve(new JSObject()
                .put("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .put("ciphertext", Base64.encodeToString(data, Base64.NO_WRAP)));
        } catch (Exception ignored) {
            call.reject("seal-failed");
        }
    }

    @PluginMethod public void open(PluginCall call) {
        try {
            byte[] iv = Base64.decode(call.getString("iv"), Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, iv));
            cipher.updateAAD(call.getString("context").getBytes(StandardCharsets.UTF_8));
            byte[] data = cipher.doFinal(Base64.decode(call.getString("ciphertext"), Base64.NO_WRAP));
            call.resolve(new JSObject().put("plaintext", new String(data, StandardCharsets.UTF_8)));
        } catch (Exception ignored) {
            call.reject("open-failed");
        }
    }
}
