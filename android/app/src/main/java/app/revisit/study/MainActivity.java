package app.revisit.study;

import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup.MarginLayoutParams;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(RevisitFiles.class);
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            fitWebViewInsideSystemBars(getBridge().getWebView());
        }
    }

    private void fitWebViewInsideSystemBars(WebView webView) {
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, insets) -> {
            Insets unsafe = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            MarginLayoutParams layout = (MarginLayoutParams) view.getLayoutParams();
            if (layout.leftMargin != unsafe.left || layout.topMargin != unsafe.top ||
                layout.rightMargin != unsafe.right || layout.bottomMargin != unsafe.bottom) {
                layout.setMargins(unsafe.left, unsafe.top, unsafe.right, unsafe.bottom);
                view.setLayoutParams(layout);
            }
            // Pass the remaining insets through so the WebView can still respond to the keyboard.
            return insets.inset(unsafe.left, unsafe.top, unsafe.right, unsafe.bottom);
        });
        ViewCompat.requestApplyInsets(webView);
    }
}
