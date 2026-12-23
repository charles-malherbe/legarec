package fr.legarec.espace;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.widget.Toast;
import androidx.core.content.FileProvider;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;

/**
 * Hands a file made by a page (a PDF, an export) to the applications of the phone: a WebView cannot download one. Called by
 * `saveFile` of packages/platform. One file is kept at a time, until the next one or the next start.
 */
@CapacitorPlugin(name = "Files")
public class FilesPlugin extends Plugin {

    @Override
    public void load() {
        emptyFolder();
    }

    @PluginMethod
    public void share(PluginCall call) {
        String type = call.getString("type", "application/octet-stream");
        String data = call.getString("data");
        // A name, never a path.
        String name = call.getString("name", "document").replaceAll("[^\\p{L}\\p{N}._-]", "_").replaceAll("^\\.+", "");
        try {
            if (data == null) throw new IllegalArgumentException("No data");
            emptyFolder();
            File file = new File(folder(), name.isEmpty() ? "document" : name);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(Base64.decode(data, Base64.DEFAULT));
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent open = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent send = new Intent(Intent.ACTION_SEND)
                .setType(type)
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            // Read from here by the sheet of the system, for its preview and the right to read the file.
            send.setClipData(ClipData.newRawUri(null, uri));
            Intent chooser = Intent.createChooser(send, null).putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { open });
            getActivity().startActivity(chooser);
            call.resolve();
        } catch (IOException | RuntimeException error) {
            getActivity().runOnUiThread(() -> Toast.makeText(getContext(), R.string.file_failed, Toast.LENGTH_LONG).show());
            call.reject("The file could not be handed over");
        }
    }

    private File folder() throws IOException {
        File folder = new File(getContext().getCacheDir(), "shared");
        if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("No folder");
        return folder;
    }

    private void emptyFolder() {
        File[] files = new File(getContext().getCacheDir(), "shared").listFiles();
        if (files != null) for (File file : files) file.delete();
    }
}
