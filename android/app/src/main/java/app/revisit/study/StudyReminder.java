package app.revisit.study;

import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import com.getcapacitor.JSObject;
import java.util.Calendar;

public class StudyReminder extends BroadcastReceiver {
    static final int NOTIFICATION_ID = 410;
    private static final String CHANNEL = "study-reminders";
    private static final String FIRE = "app.revisit.study.REMINDER";

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("study_reminder", Context.MODE_PRIVATE);
    }

    static JSObject read(Context context) {
        SharedPreferences prefs = preferences(context);
        JSObject result = new JSObject();
        result.put("enabled", prefs.getBoolean("enabled", false));
        result.put("hour", prefs.getInt("hour", 8));
        result.put("minute", prefs.getInt("minute", 0));
        result.put("days", prefs.getInt("days", 127));
        return result;
    }

    static boolean notificationsAllowed(Context context) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = context.getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL);
            return channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
        }
        return true;
    }

    static boolean save(Context context, boolean enabled, int hour, int minute, int days) {
        SharedPreferences prefs = preferences(context);
        long revision = prefs.getLong("revision", 0) + 1;
        if (!prefs.edit().putBoolean("enabled", enabled).putInt("hour", hour)
            .putInt("minute", minute).putInt("days", days).putLong("revision", revision).commit()) return false;
        schedule(context);
        return true;
    }

    private static void schedule(Context context) {
        SharedPreferences prefs = preferences(context);
        Intent intent = new Intent(context, StudyReminder.class).setAction(FIRE)
            .putExtra("revision", prefs.getLong("revision", 0));
        PendingIntent alarm = PendingIntent.getBroadcast(context, NOTIFICATION_ID, intent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        alarms.cancel(alarm);
        if (!prefs.getBoolean("enabled", false)) return;
        Calendar now = Calendar.getInstance();
        int hour = prefs.getInt("hour", 8);
        int minute = prefs.getInt("minute", 0);
        int days = prefs.getInt("days", 127);
        for (int offset = 0; offset <= 7; offset++) {
            Calendar next = (Calendar) now.clone();
            next.add(Calendar.DATE, offset);
            int weekday = (next.get(Calendar.DAY_OF_WEEK) + 5) % 7;
            if ((days & (1 << weekday)) == 0) continue;
            next.set(Calendar.HOUR_OF_DAY, hour);
            next.set(Calendar.MINUTE, minute);
            next.set(Calendar.SECOND, 0);
            next.set(Calendar.MILLISECOND, 0);
            if (next.after(now)) {
                alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.getTimeInMillis(), alarm);
                return;
            }
        }
    }

    @Override
    @SuppressLint("MissingPermission")
    public void onReceive(Context context, Intent intent) {
        if (FIRE.equals(intent.getAction())) {
            SharedPreferences prefs = preferences(context);
            if (!prefs.getBoolean("enabled", false) || intent.getLongExtra("revision", -1) != prefs.getLong("revision", 0)) return;
            if (notificationsAllowed(context)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.getSystemService(NotificationManager.class).createNotificationChannel(
                        new NotificationChannel(CHANNEL, "Study reminders", NotificationManager.IMPORTANCE_DEFAULT));
                }
                Intent launch = new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN)
                    .addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                PendingIntent open = PendingIntent.getActivity(context, NOTIFICATION_ID, launch, PendingIntent.FLAG_IMMUTABLE);
                NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, new NotificationCompat.Builder(context, CHANNEL)
                    .setSmallIcon(R.drawable.ic_study_reminder).setContentTitle("Time to revisit")
                    .setContentText("Pick up where you left off, or review a saved item.").setContentIntent(open)
                    .setAutoCancel(true).setCategory(NotificationCompat.CATEGORY_REMINDER).build());
            }
        }
        schedule(context);
    }
}
