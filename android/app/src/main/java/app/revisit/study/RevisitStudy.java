package app.revisit.study;

import android.Manifest;
import android.os.Build;
import android.view.HapticFeedbackConstants;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "RevisitStudy", permissions = {
    @Permission(alias = "notifications", strings = {Manifest.permission.POST_NOTIFICATIONS})
})
public class RevisitStudy extends Plugin {
    @PluginMethod
    public void reminder(PluginCall call) {
        JSObject state = StudyReminder.read(getContext());
        state.put("allowed", StudyReminder.notificationsAllowed(getContext()));
        call.resolve(state);
    }

    @PluginMethod
    public void setReminder(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (enabled && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            getPermissionState("notifications") != com.getcapacitor.PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "notificationPermissionResult");
            return;
        }
        saveReminder(call, enabled);
    }

    @PermissionCallback
    private void notificationPermissionResult(PluginCall call) {
        saveReminder(call, true);
    }

    private void saveReminder(PluginCall call, boolean enabled) {
        if (enabled && !StudyReminder.notificationsAllowed(getContext())) {
            reminder(call);
            return;
        }
        int hour = call.getInt("hour", -1);
        int minute = call.getInt("minute", -1);
        int days = call.getInt("days", 0);
        if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || days < 1 || days > 127) {
            call.reject("Invalid reminder schedule.");
            return;
        }
        if (!StudyReminder.save(getContext(), enabled, hour, minute, days)) {
            call.reject("The reminder could not be saved on this device.");
            return;
        }
        if (!enabled) NotificationManagerCompat.from(getContext()).cancel(StudyReminder.NOTIFICATION_ID);
        reminder(call);
    }

    @PluginMethod
    public void haptic(PluginCall call) {
        boolean complete = "complete".equals(call.getString("kind"));
        int effect;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            effect = complete ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.CLOCK_TICK;
        } else {
            effect = complete ? HapticFeedbackConstants.VIRTUAL_KEY : HapticFeedbackConstants.CLOCK_TICK;
        }
        getActivity().runOnUiThread(() -> {
            getBridge().getWebView().performHapticFeedback(effect);
            call.resolve();
        });
    }
}
