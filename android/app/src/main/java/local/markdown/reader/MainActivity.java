package local.markdown.reader;

import android.os.Bundle;
import android.webkit.ValueCallback;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ReaderFilesPlugin.class);
        super.onCreate(savedInstanceState);
        // System back gesture / button: let the web app close sheets or step back first,
        // and only finish the activity when the library root has nothing left to do.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                dispatchBackToWeb();
            }
        });
    }

    private void dispatchBackToWeb() {
        if (bridge == null || bridge.getWebView() == null) {
            finish();
            return;
        }
        bridge.getWebView().evaluateJavascript(
            "(function(){try{return !!(window.__qingyueHandleBack && window.__qingyueHandleBack());}catch(e){return false;}})()",
            new ValueCallback<String>() {
                @Override
                public void onReceiveValue(String value) {
                    if (!"true".equals(value)) {
                        finish();
                    }
                }
            }
        );
    }
}
