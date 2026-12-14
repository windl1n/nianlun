package app.nianlun.trial;

import android.app.Activity;
import android.app.PendingIntent;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.CommonStatusCodes;
import com.google.android.gms.common.api.Scope;
import java.util.Collections;

/** Google Play services owns the account chooser. No credentials are written
 * into the database, activity state, app logs or browser storage. */
@CapacitorPlugin(name = "NianlunDriveAuth")
public final class DriveAuthPlugin extends Plugin {
    static final String SCOPE = "https://www.googleapis.com/auth/drive.appdata";
    private ActivityResultLauncher<IntentSenderRequest> chooser;
    private PluginCall pending;
    private String activeToken;

    @Override public void load() {
        chooser = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(), this::onSelection);
    }

    private AuthorizationClient client() {
        return Identity.getAuthorizationClient(getActivity());
    }

    @PluginMethod public void authorize(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (pending != null) {
                call.reject("busy");
                return;
            }
            if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(getContext()) != ConnectionResult.SUCCESS) {
                call.reject("unavailable");
                return;
            }
            pending = call;
            try {
                AuthorizationRequest.Builder request = AuthorizationRequest.builder()
                    .setRequestedScopes(Collections.singletonList(new Scope(SCOPE)))
                    .setOptOutIncludingGrantedScopes(true);
                if (Boolean.TRUE.equals(call.getBoolean("selectAccount"))) {
                    request.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT);
                }
                client().authorize(request.build())
                    .addOnSuccessListener(result -> {
                        if (pending != call) return;
                        if (result.hasResolution()) {
                            if (!Boolean.TRUE.equals(call.getBoolean("interactive"))) {
                                reject("expired");
                                return;
                            }
                            PendingIntent intent = result.getPendingIntent();
                            if (intent == null) {
                                reject("unavailable");
                                return;
                            }
                            try {
                                chooser.launch(new IntentSenderRequest.Builder(intent).build());
                            } catch (RuntimeException error) {
                                reject("unavailable");
                            }
                        } else {
                            finish(result);
                        }
                    })
                    .addOnFailureListener(error -> { if (pending == call) fail(error); })
                    .addOnCanceledListener(() -> { if (pending == call) reject("cancelled"); });
            } catch (RuntimeException error) {
                reject("configuration");
            }
        });
    }

    private void onSelection(ActivityResult result) {
        if (pending == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            reject("cancelled");
            return;
        }
        try {
            finish(client().getAuthorizationResultFromIntent(result.getData()));
        } catch (ApiException | RuntimeException error) {
            fail(error);
        }
    }

    private void fail(Exception error) {
        if (error instanceof ApiException) {
            int code = ((ApiException) error).getStatusCode();
            if (code == CommonStatusCodes.DEVELOPER_ERROR) { reject("configuration"); return; }
            if (code == CommonStatusCodes.NETWORK_ERROR) { reject("network"); return; }
            if (code == CommonStatusCodes.CANCELED) { reject("cancelled"); return; }
        }
        reject("denied");
    }

    private void finish(AuthorizationResult result) {
        String token = result.getAccessToken();
        if (token == null || token.isEmpty() || !result.getGrantedScopes().contains(SCOPE)) {
            reject("denied");
            return;
        }
        PluginCall call = pending;
        pending = null;
        activeToken = token;
        call.resolve(new JSObject().put("token", token));
    }

    private void reject(String code) {
        PluginCall call = pending;
        pending = null;
        if (call != null) call.reject(code);
    }

    @PluginMethod public void clear(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            String token = activeToken;
            activeToken = null;
            if (token == null) {
                call.resolve();
                return;
            }
            try {
                client().clearToken(ClearTokenRequest.builder().setToken(token).build())
                    .addOnCompleteListener(task -> call.resolve());
            } catch (RuntimeException error) {
                call.resolve();
            }
        });
    }

    @Override protected void handleOnDestroy() {
        pending = null;
        activeToken = null;
        if (chooser != null) chooser.unregister();
    }
}
