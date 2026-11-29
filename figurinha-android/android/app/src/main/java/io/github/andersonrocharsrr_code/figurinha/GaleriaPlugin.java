package io.github.andersonrocharsrr_code.figurinha;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Parte nativa do Figurinha com Som: o vídeo da figurinha é montado no app (tela web) e chega aqui em pedaços.
 * Ao concluir, vai para a galeria (Filmes › Figurinha com Som), de onde o WhatsApp pega para criar a figurinha.
 * Também abre o WhatsApp e compartilha o vídeo direto com ele.
 */
@CapacitorPlugin(
    name = "Galeria",
    permissions = {
        @Permission(alias = "armazenamento", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE })
    }
)
public class GaleriaPlugin extends Plugin {

    private static final String PASTA = "Figurinha com Som";
    private static final String[] WHATSAPP = { "com.whatsapp", "com.whatsapp.w4b" };
    private final ExecutorService fila = Executors.newSingleThreadExecutor();
    private final Map<String, OutputStream> abertos = new HashMap<>();
    private final Map<String, File> arquivos = new HashMap<>();

    private static String nomeSeguro(String n) {
        String s = n.replaceAll("[^\\w.\\- ]+", "_").trim();
        return s.isEmpty() ? "figurinha.mp4" : s;
    }

    /** Começa um arquivo novo na pasta temporária. */
    @PluginMethod
    public void criar(PluginCall call) {
        fila.execute(() -> {
            try {
                File pasta = new File(getContext().getCacheDir(), "saida");
                if (!pasta.exists() && !pasta.mkdirs()) throw new IOException("sem pasta temporária");
                String id = UUID.randomUUID().toString();
                File f = new File(pasta, id + ".tmp");
                abertos.put(id, new FileOutputStream(f));
                arquivos.put(id, f);
                JSObject r = new JSObject();
                r.put("id", id);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Não consegui começar o arquivo: " + e.getMessage());
            }
        });
    }

    /** Acrescenta um pedaço (base64) no fim do arquivo. */
    @PluginMethod
    public void escrever(PluginCall call) {
        String id = call.getString("id", "");
        String dados = call.getString("dados", "");
        fila.execute(() -> {
            OutputStream out = abertos.get(id);
            if (out == null) { call.reject("Arquivo não está aberto"); return; }
            try {
                out.write(Base64.decode(dados, Base64.DEFAULT));
                call.resolve();
            } catch (Exception e) {
                call.reject("Não consegui gravar (memória cheia?): " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void descartar(PluginCall call) {
        String id = call.getString("id", "");
        fila.execute(() -> {
            fechar(id);
            File f = arquivos.remove(id);
            if (f != null) f.delete();
            call.resolve();
        });
    }

    private void fechar(String id) {
        OutputStream out = abertos.remove(id);
        if (out != null) try { out.close(); } catch (IOException ignored) {}
    }

    /** Termina o arquivo e coloca na galeria. */
    @PluginMethod
    public void concluir(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29 && getPermissionState("armazenamento") != PermissionState.GRANTED) {
            requestPermissionForAlias("armazenamento", call, "depoisDaPermissao");
            return;
        }
        fila.execute(() -> concluirAgora(call));
    }

    @PermissionCallback
    private void depoisDaPermissao(PluginCall call) {
        if (getPermissionState("armazenamento") == PermissionState.GRANTED) fila.execute(() -> concluirAgora(call));
        else call.reject("Sem permissão para gravar na memória do celular");
    }

    private void concluirAgora(PluginCall call) {
        String id = call.getString("id", "");
        String nome = nomeSeguro(call.getString("nome", "figurinha.mp4"));
        String mime = call.getString("mime", "video/mp4");
        fechar(id);
        File origem = arquivos.remove(id);
        if (origem == null || !origem.exists()) { call.reject("Arquivo temporário sumiu"); return; }
        String raiz = Environment.DIRECTORY_MOVIES;
        try {
            Uri uri;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, nome);
                cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, raiz + "/" + PASTA);
                cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                uri = cr.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), cv);
                if (uri == null) throw new IOException("A galeria recusou o arquivo");
                try (InputStream in = new FileInputStream(origem); OutputStream out = cr.openOutputStream(uri)) {
                    if (out == null) throw new IOException("A galeria recusou o arquivo");
                    copiar(in, out);
                } catch (IOException e) {
                    cr.delete(uri, null, null);
                    throw e;
                }
                ContentValues pronto = new ContentValues();
                pronto.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(uri, pronto, null, null);
            } else {
                File pasta = new File(Environment.getExternalStoragePublicDirectory(raiz), PASTA);
                if (!pasta.exists() && !pasta.mkdirs()) throw new IOException("Não consegui criar a pasta");
                File dest = new File(pasta, nome);
                int n = 1;
                String base = nome.replaceAll("\\.[^.]+$", ""), ext = nome.substring(base.length());
                while (dest.exists()) dest = new File(pasta, base + " (" + (n++) + ")" + ext);
                try (InputStream in = new FileInputStream(origem); OutputStream out = new FileOutputStream(dest)) {
                    copiar(in, out);
                }
                MediaScannerConnection.scanFile(getContext(), new String[] { dest.getAbsolutePath() }, new String[] { mime }, null);
                uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", dest);
            }
            JSObject r = new JSObject();
            r.put("uri", uri.toString());
            r.put("pasta", "Filmes › " + PASTA);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Não consegui salvar na galeria: " + e.getMessage());
        } finally {
            origem.delete();
        }
    }

    private static void copiar(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[1 << 16];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }

    /** O arquivo ainda está na galeria? (a pessoa pode ter apagado) */
    @PluginMethod
    public void existe(PluginCall call) {
        String uri = call.getString("uri", "");
        boolean ok = false;
        try (InputStream in = getContext().getContentResolver().openInputStream(Uri.parse(uri))) {
            ok = in != null;
        } catch (Exception ignored) {}
        JSObject r = new JSObject();
        r.put("existe", ok);
        call.resolve(r);
    }

    /** Abre o WhatsApp (o normal ou o Business). */
    @PluginMethod
    public void abrirWhatsApp(PluginCall call) {
        for (String p : WHATSAPP) {
            Intent i = getContext().getPackageManager().getLaunchIntentForPackage(p);
            if (i != null) {
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().startActivity(i);
                call.resolve();
                return;
            }
        }
        call.reject("WhatsApp não encontrado neste celular");
    }

    /** Compartilha o vídeo: direto com o WhatsApp (whatsapp=true) ou pela lista de apps. */
    @PluginMethod
    public void compartilhar(PluginCall call) {
        String uri = call.getString("uri");
        String mime = call.getString("mime", "video/mp4");
        boolean whats = Boolean.TRUE.equals(call.getBoolean("whatsapp", false));
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType(mime);
        i.putExtra(Intent.EXTRA_STREAM, Uri.parse(uri));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        if (whats) {
            for (String p : WHATSAPP) {
                try {
                    i.setPackage(p);
                    getActivity().startActivity(i);
                    call.resolve();
                    return;
                } catch (ActivityNotFoundException ignored) {}
            }
            i.setPackage(null);
        }
        try {
            Intent escolha = Intent.createChooser(i, "Mandar a figurinha");
            escolha.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(escolha);
            call.resolve();
        } catch (Exception e) {
            call.reject("Não consegui compartilhar");
        }
    }

    /** Apaga sobras de arquivos temporários de vezes anteriores. */
    @PluginMethod
    public void limparTemporarios(PluginCall call) {
        fila.execute(() -> {
            File pasta = new File(getContext().getCacheDir(), "saida");
            File[] lista = pasta.listFiles();
            if (lista != null) for (File f : lista) if (!arquivos.containsValue(f)) f.delete();
            call.resolve();
        });
    }
}
