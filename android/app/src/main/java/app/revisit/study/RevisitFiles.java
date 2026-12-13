package app.revisit.study;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

@CapacitorPlugin(name = "RevisitFiles")
public final class RevisitFiles extends Plugin {
    private static final int MAX_ARCHIVE_BYTES = 48 * 1024 * 1024;
    private Uri pending;

    @Override
    public void load() {
        remember(getActivity().getIntent(), false);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        remember(intent, true);
    }

    @SuppressWarnings("deprecation")
    private synchronized void remember(Intent intent, boolean notify) {
        if (intent == null) return;
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) uri = intent.getData();
        else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            android.os.Parcelable stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream instanceof Uri) uri = (Uri) stream;
        }
        if (uri != null && "content".equals(uri.getScheme())) {
            pending = uri;
            if (notify) notifyListeners("packAvailable", new JSObject(), true);
        }
    }

    @PluginMethod
    public void takePack(PluginCall call) {
        Uri uri;
        synchronized (this) {
            uri = pending;
            pending = null;
        }
        JSObject result = new JSObject();
        if (uri == null) { call.resolve(result); return; }
        try (InputStream stream = getContext().getContentResolver().openInputStream(uri);
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            if (stream == null) throw new IOException("The document could not be opened.");
            byte[] buffer = new byte[32768];
            int count;
            while ((count = stream.read(buffer)) != -1) {
                if (bytes.size() + count > MAX_ARCHIVE_BYTES) throw new IOException("The ZIP exceeds 48 MB.");
                bytes.write(buffer, 0, count);
            }
            String name = "Imported.zip";
            try (Cursor cursor = getContext().getContentResolver().query(uri,
                         new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null) name = cursor.getString(0);
            }
            result.put("name", name);
            result.put("data", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
            call.resolve(result);
        } catch (IOException | SecurityException error) {
            call.reject("Could not read this study archive.", error);
        }
    }

    @PluginMethod
    public void saveBackup(PluginCall call) {
        if (call.getString("data") == null) { call.reject("No backup data was provided."); return; }
        saveDocument(call, "application/json", "revisit-backup.json");
    }

    private File zipFile(String id) {
        if (id == null || !id.matches("[0-9a-f-]{36}")) return null;
        return new File(getContext().getCacheDir(), "revisit-export-" + id + ".zip");
    }

    @PluginMethod
    public void writeZipChunk(PluginCall call) {
        String id = call.getString("id");
        boolean first = id == null;
        if (first) id = UUID.randomUUID().toString();
        File zip = zipFile(id);
        String data = call.getString("data");
        if (zip == null || (!first && !zip.isFile()) || data == null || data.length() > 262144) {
            call.reject("This ZIP export could not be prepared.");
            return;
        }
        try {
            byte[] chunk = Base64.decode(data, Base64.NO_WRAP);
            if (chunk.length == 0 || zip.length() + chunk.length > MAX_ARCHIVE_BYTES) throw new IOException("Invalid ZIP size.");
            try (FileOutputStream output = new FileOutputStream(zip, !first)) {
                output.write(chunk);
            }
            JSObject result = new JSObject();
            result.put("id", id);
            call.resolve(result);
        } catch (IOException | IllegalArgumentException | SecurityException error) {
            zip.delete();
            call.reject("Could not prepare the ZIP.", error);
        }
    }

    @PluginMethod
    public void saveZip(PluginCall call) {
        File zip = zipFile(call.getString("id"));
        if (zip == null || !zip.isFile() || zip.length() == 0) {
            call.reject("This ZIP is unavailable.");
            return;
        }
        saveDocument(call, "application/zip", "revisit-collection.zip");
    }

    @PluginMethod
    public void discardZip(PluginCall call) {
        File zip = zipFile(call.getString("id"));
        if (zip != null) zip.delete();
        call.resolve();
    }

    private void saveDocument(PluginCall call, String mime, String defaultName) {
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime);
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("name", defaultName));
        startActivityForResult(call, intent, "finishSave");
    }

    @ActivityCallback
    private void finishSave(PluginCall call, ActivityResult result) {
        if (call == null) return;
        boolean isZip = call.getMethodName().equals("saveZip");
        File zip = isZip ? zipFile(call.getString("id")) : null;
        Intent data = result.getData();
        try {
            if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null) {
                call.resolve();
                return;
            }
            if (isZip && (zip == null || !zip.isFile())) throw new IOException("The temporary ZIP is unavailable.");
            try (OutputStream stream = getContext().getContentResolver().openOutputStream(data.getData(), "wt")) {
                if (stream == null) throw new IOException("The selected destination is unavailable.");
                if (isZip) {
                    try (FileInputStream source = new FileInputStream(zip)) {
                        byte[] buffer = new byte[32768];
                        int length;
                        while ((length = source.read(buffer)) != -1) stream.write(buffer, 0, length);
                    }
                } else {
                    stream.write(call.getString("data", "").getBytes(StandardCharsets.UTF_8));
                }
            }
            call.resolve();
        } catch (IOException | SecurityException | IllegalArgumentException error) {
            call.reject("Could not save the file.", error);
        } finally {
            if (zip != null) zip.delete();
        }
    }
}
