package io.github.andersonrocharsrr_code.fotonota;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.Bridge;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Fotos e prints que chegam pelo "Compartilhar" de outro app. A activity guarda as imagens (como data URL)
 * e o app pega com pegar(); quando o app já está aberto, avisa com o evento "recebido".
 */
@CapacitorPlugin(name = "Recebido")
public class RecebidoPlugin extends Plugin {

    private static final List<String> pendentes = new ArrayList<>();
    private static final int MAX_BYTES = 40 * 1024 * 1024;

    static void guardar(Context ctx, Intent intent) {
        if (intent == null) return;
        String acao = intent.getAction();
        List<Uri> uris = new ArrayList<>();
        try {
            if (Intent.ACTION_SEND.equals(acao)) {
                Uri u = Build.VERSION.SDK_INT >= 33
                    ? intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class)
                    : intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) uris.add(u);
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(acao)) {
                ArrayList<Uri> lista = Build.VERSION.SDK_INT >= 33
                    ? intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri.class)
                    : intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (lista != null) uris.addAll(lista);
            } else {
                return;
            }
        } catch (Exception e) {
            return;
        }
        for (Uri u : uris) {
            try (InputStream in = ctx.getContentResolver().openInputStream(u)) {
                if (in == null) continue;
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    if (out.size() > MAX_BYTES) break;
                }
                if (out.size() > MAX_BYTES) continue;
                String tipo = ctx.getContentResolver().getType(u);
                if (tipo == null || !tipo.startsWith("image/")) tipo = "image/jpeg";
                synchronized (pendentes) {
                    pendentes.add("data:" + tipo + ";base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
                }
            } catch (Exception ignored) {
            }
        }
        // Não repetir as mesmas imagens se a activity for recriada (girar a tela etc.).
        intent.setAction(Intent.ACTION_MAIN);
        intent.removeExtra(Intent.EXTRA_STREAM);
    }

    static void avisar(Bridge bridge) {
        if (bridge == null) return;
        Plugin p = bridge.getPlugin("Recebido") != null ? bridge.getPlugin("Recebido").getInstance() : null;
        if (p instanceof RecebidoPlugin) ((RecebidoPlugin) p).notifyListeners("recebido", new JSObject(), true);
    }

    @PluginMethod
    public void pegar(PluginCall call) {
        JSArray arr = new JSArray();
        synchronized (pendentes) {
            for (String s : pendentes) arr.put(s);
            pendentes.clear();
        }
        JSObject ret = new JSObject();
        ret.put("imagens", arr);
        call.resolve(ret);
    }
}
