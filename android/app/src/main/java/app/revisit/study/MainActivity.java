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
        registerPlugin(RevisitStudy.class);
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            fitWebViewInsideSafeArea(getBridge().getWebView());
        }
    }

    private void fitWebViewInsideSafeArea(WebView webView) {
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, insets) -> {
            int obstructions = WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() |
                WindowInsetsCompat.Type.ime();
            Insets unsafe = insets.getInsets(obstructions);
            MarginLayoutParams layout = (MarginLayoutParams) view.getLayoutParams();
            if (layout.leftMargin != unsafe.left || layout.topMargin != unsafe.top ||
                layout.rightMargin != unsafe.right || layout.bottomMargin != unsafe.bottom) {
                layout.setMargins(unsafe.left, unsafe.top, unsafe.right, unsafe.bottom);
                view.setLayoutParams(layout);
            }
            // Forward only the insets that remain after fitting the WebView.
            return insets.inset(unsafe.left, unsafe.top, unsafe.right, unsafe.bottom);
        });
        ViewCompat.requestApplyInsets(webView);
    }
}
