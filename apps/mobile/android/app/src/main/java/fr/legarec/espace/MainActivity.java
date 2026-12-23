package fr.legarec.espace;

import android.os.Build;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

/** Shows espace.legarec.fr (capacitor.config.json) and adds what a web page cannot do on a phone. */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Without « Rester connecté », the session ends with the application, as it ends with a browser.
        if (savedInstanceState == null) CookieManager.getInstance().removeSessionCookies(null);
        registerPlugin(FilesPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // No debtor on the thumbnail of the recent applications.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false);
        // The phone has no WebView: Capacitor already says so on the screen.
        if (bridge == null) return;
        bridge.setWebViewClient(new PortalClient(bridge));
        getOnBackPressedDispatcher().addCallback(
            this,
            new OnBackPressedCallback(true) {
                @Override
                public void handleOnBackPressed() {
                    WebView page = bridge.getWebView();
                    if (page.canGoBack()) page.goBack();
                    else moveTaskToBack(true);
                }
            }
        );
    }

    private static class PortalClient extends BridgeWebViewClient {

        PortalClient(Bridge bridge) {
            super(bridge);
        }

        /** The server answered: its own page (the maintenance page, sent with a 503) stays, rather than « Connexion impossible ». */
        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {}
    }
}
