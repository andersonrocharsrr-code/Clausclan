package io.github.andersonrocharsrr_code.baixar;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.graphics.Color;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Parte nativa do Salva Vídeo:
 * - pegar: abre a página do vídeo (como um navegador de computador, guardando os cookies do TikTok);
 * - baixar: baixa o arquivo do vídeo (com os mesmos cookies, senão o TikTok recusa) para a pasta temporária;
 * - gravarCache / publicar: grava o MP3 feito no app e põe o arquivo na galeria (Filmes ou Música → "Salva Vídeo");
 * - abrir: abre o vídeo/áudio no player do celular;
 * - linkCompartilhado: link que chegou pelo "Compartilhar" do TikTok.
 */
@CapacitorPlugin(
    name = "Baixador",
    permissions = { @Permission(alias = "armazenamento", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }) }
)
public class BaixadorPlugin extends Plugin {

    private static final String UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final String PASTA = "Salva Vídeo";

    private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
    private final ExecutorService fila = Executors.newCachedThreadPool();
    private final Set<String> cancelados = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private String linkPendente = null;

    // ---------- Link que chega pelo "Compartilhar" ----------

    @Override
    public void load() {
        Intent i = getActivity().getIntent();
        bolhaPendente = i != null && i.getBooleanExtra("bolha", false);
        if (bolhaPendente) i.removeExtra("bolha");
        linkPendente = textoDoIntent(i);
        if (prefs().getBoolean(RapidoActivity.PREF_LIGADO, false)) iniciarBolha();
    }

    private boolean bolhaPendente = false;

    // Ícone flutuante some enquanto o app está na tela e volta quando sai.
    @Override
    protected void handleOnResume() { super.handleOnResume(); BolhaService.appVisivel(true); }

    @Override
    protected void handleOnPause() { super.handleOnPause(); BolhaService.appVisivel(false); }

    private boolean iniciarBolha() {
        if (!BolhaService.podeSobrepor(getContext())) return false;
        Intent s = new Intent(getContext(), BolhaService.class);
        try {
            if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(s); else getContext().startService(s);
        } catch (Exception e) { return false; }
        BolhaService.appVisivel(true);
        return true;
    }

    /** Aberto pelo toque no ícone flutuante (desde a última vez que perguntou). */
    @PluginMethod
    public void veioDaBolha(PluginCall call) {
        JSObject r = new JSObject();
        r.put("sim", bolhaPendente);
        bolhaPendente = false;
        call.resolve(r);
    }

    /** Volta para o app de antes (TikTok) depois de baixar pelo ícone flutuante. */
    @PluginMethod
    public void voltar(PluginCall call) {
        getActivity().runOnUiThread(() -> getActivity().moveTaskToBack(true));
        call.resolve();
    }

    /** Abre a tela do Android "Aparecer sobre outros apps" para o ícone flutuante poder aparecer. */
    @PluginMethod
    public void pedirSobrepor(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null && intent.getBooleanExtra("bolha", false)) {
            intent.removeExtra("bolha");
            bolhaPendente = false;
            notifyListeners("bolha", new JSObject(), true);
            return;
        }
        String t = textoDoIntent(intent);
        if (t != null) {
            linkPendente = null;
            JSObject r = new JSObject();
            r.put("texto", t);
            notifyListeners("link", r, true);
        }
    }

    private static String textoDoIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return null;
        // Aberto pela tela de apps recentes: o Android entrega de novo o link antigo do Compartilhar. Ignora.
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        CharSequence t = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        intent.setAction(Intent.ACTION_MAIN); // não ler de novo se a tela for recriada
        return t == null ? null : t.toString();
    }

    /** Chave "Download rápido" do menu: ligada, o Compartilhar baixa direto sem abrir o app (RapidoActivity). */
    @PluginMethod
    public void rapidoLigado(PluginCall call) {
        JSObject r = new JSObject();
        r.put("ligado", prefs().getBoolean(RapidoActivity.PREF_LIGADO, false));
        r.put("sobrepor", BolhaService.podeSobrepor(getContext()));
        r.put("uso", BolhaService.temAcessoUso(getContext()));
        call.resolve(r);
    }

    /** Abre a tela do Android "Acesso ao uso": o ícone precisa saber quando o TikTok está na tela. */
    @PluginMethod
    public void pedirUso(PluginCall call) {
        try {
            Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        } catch (Exception e) {
            Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
        }
        call.resolve();
    }

    @PluginMethod
    public void ligarRapido(PluginCall call) {
        boolean ligado = Boolean.TRUE.equals(call.getBoolean("ligado", false));
        prefs().edit().putBoolean(RapidoActivity.PREF_LIGADO, ligado).apply();
        boolean bolha = false;
        if (ligado) bolha = iniciarBolha();
        else getContext().stopService(new Intent(getContext(), BolhaService.class));
        JSObject r = new JSObject();
        r.put("sobrepor", BolhaService.podeSobrepor(getContext()));
        r.put("uso", BolhaService.temAcessoUso(getContext()));
        r.put("bolha", bolha);
        call.resolve(r);
    }

    /** Vídeos salvos pelo "Baixar rápido" (sem abrir o app) desde a última vez: o app põe no Histórico. */
    @PluginMethod
    public void rapidos(PluginCall call) {
        android.content.SharedPreferences p = prefs();
        String l;
        synchronized (RapidoService.class) {
            l = p.getString(RapidoService.PREF_FEITOS, "[]");
            p.edit().remove(RapidoService.PREF_FEITOS).apply();
        }
        JSObject r = new JSObject();
        try { r.put("lista", new JSONArray(l)); } catch (Exception e) { r.put("lista", new JSONArray()); }
        call.resolve(r);
    }

    @PluginMethod
    public void linkCompartilhado(PluginCall call) {
        JSObject r = new JSObject();
        r.put("texto", linkPendente);
        linkPendente = null;
        call.resolve(r);
    }

    // ---------- Internet ----------

    /** Abre a URL seguindo os redirecionamentos à mão, para guardar os cookies de cada passo. */
    /**
     * Endereço seguro para o Java: troca por %XX os caracteres que não podem aparecer cru num endereço
     * (espaço, |, ^, {, }, acentos…). O Instagram às vezes manda endereços com eles, e o Java recusava
     * ("Illegal character in query"). Os % que já existem ficam como estão.
     */
    static String urlSegura(String u) {
        StringBuilder sb = new StringBuilder();
        for (byte b : u.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xff;
            boolean ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')
                || "-._~:/?#[]@!$&'()*+,;=%".indexOf(c) >= 0;
            if (ok) sb.append((char) c);
            else sb.append('%').append(String.format("%02X", c));
        }
        return sb.toString();
    }

    private HttpURLConnection abrirConexao(String endereco) throws IOException {
        String atual = urlSegura(endereco);
        for (int i = 0; i < 10; i++) {
            URL url = new URL(atual);
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", UA);
            c.setRequestProperty("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8");
            c.setRequestProperty("Accept", "*/*");
            String host = url.getHost();
            if (host.endsWith("instagram.com") || host.endsWith("cdninstagram.com") || host.endsWith("fbcdn.net")) c.setRequestProperty("Referer", "https://www.instagram.com/");
            else if (!host.endsWith("tikwm.com")) c.setRequestProperty("Referer", "https://www.tiktok.com/");
            // Para os cookies basta o site (sem o resto do endereço, que pode ter caracteres estranhos).
            URI uri = URI.create(url.getProtocol() + "://" + url.getHost() + "/");
            for (Map.Entry<String, List<String>> e : cookies.get(uri, new HashMap<>()).entrySet()) {
                if (!e.getValue().isEmpty()) c.setRequestProperty(e.getKey(), join(e.getValue()));
            }
            int st = c.getResponseCode();
            cookies.put(uri, c.getHeaderFields());
            if (st >= 300 && st < 400 && c.getHeaderField("Location") != null) {
                atual = urlSegura(new URL(url, c.getHeaderField("Location")).toString());
                c.disconnect();
                continue;
            }
            return c;
        }
        throw new IOException("Redirecionamentos demais");
    }

    private static String join(List<String> l) {
        StringBuilder sb = new StringBuilder();
        for (String s : l) { if (sb.length() > 0) sb.append("; "); sb.append(s); }
        return sb.toString();
    }

    @PluginMethod
    public void pegar(PluginCall call) {
        String url = call.getString("url");
        if (url == null) { call.reject("Sem endereço"); return; }
        fila.execute(() -> {
            HttpURLConnection c = null;
            try {
                c = abrirConexao(url);
                int st = c.getResponseCode();
                InputStream in = st >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                if (in != null) { copiar(in, buf, null); in.close(); }
                JSObject r = new JSObject();
                r.put("status", st);
                r.put("url", c.getURL().toString());
                r.put("texto", new String(buf.toByteArray(), StandardCharsets.UTF_8));
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Sem conexão: " + e.getMessage());
            } finally {
                if (c != null) c.disconnect();
            }
        });
    }

    private interface Progresso { void feito(long n); }

    private static void copiar(InputStream in, OutputStream out, Progresso p) throws IOException {
        byte[] b = new byte[64 * 1024];
        long total = 0;
        int n;
        while ((n = in.read(b)) > 0) {
            out.write(b, 0, n);
            total += n;
            if (p != null) p.feito(total);
        }
    }

    /** Baixa o primeiro endereço que funcionar da lista para a pasta temporária do app. */
    @PluginMethod
    public void baixar(PluginCall call) {
        JSArray urls = call.getArray("urls");
        String nome = call.getString("nome", "arquivo.mp4");
        String id = call.getString("id", "");
        if (urls == null || urls.length() == 0) { call.reject("Sem endereço do vídeo"); return; }
        fila.execute(() -> {
            File dest = new File(getContext().getCacheDir(), nomeSeguro(nome));
            String erro = "O TikTok não liberou o arquivo";
            List<String> lista = new ArrayList<>();
            try { lista = urls.toList(); } catch (Exception ignored) {}
            for (String u : lista) {
                if (cancelados.remove(id)) { call.reject("cancelado", "CANCELADO"); return; }
                HttpURLConnection c = null;
                try {
                    c = abrirConexao(u);
                    int st = c.getResponseCode();
                    String tipo = c.getContentType() == null ? "" : c.getContentType();
                    if (st != 200 || tipo.startsWith("text/")) { erro = "Erro " + st + " ao baixar"; continue; }
                    long total = c.getContentLengthLong();
                    final long[] ultimo = { 0 };
                    try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
                        copiar(in, out, n -> {
                            if (cancelados.contains(id)) throw new CanceladoException();
                            if (n - ultimo[0] >= 256 * 1024) {
                                ultimo[0] = n;
                                JSObject p = new JSObject();
                                p.put("id", id);
                                p.put("feito", n);
                                p.put("total", total);
                                notifyListeners("progresso", p);
                            }
                        });
                    }
                    if (dest.length() < 10 * 1024) { erro = "Arquivo vazio"; continue; }
                    JSObject r = new JSObject();
                    r.put("caminho", dest.getAbsolutePath());
                    r.put("tamanho", dest.length());
                    call.resolve(r);
                    return;
                } catch (CanceladoException e) {
                    cancelados.remove(id);
                    dest.delete();
                    call.reject("cancelado", "CANCELADO");
                    return;
                } catch (Exception e) {
                    erro = "Falha na conexão: " + e.getMessage();
                } finally {
                    if (c != null) c.disconnect();
                }
            }
            dest.delete();
            call.reject(erro);
        });
    }

    private static class CanceladoException extends RuntimeException {}

    @PluginMethod
    public void cancelar(PluginCall call) {
        String id = call.getString("id", "");
        cancelados.add(id);
        call.resolve();
    }

    private static String nomeSeguro(String n) {
        String s = n.replaceAll("[^\\w.\\-]+", "_");
        return s.isEmpty() ? "arquivo" : s;
    }

    // ---------- Vídeo em duas partes (Instagram): imagem e som separados ----------

    /** Baixa um endereço inteiro para o arquivo, avisando o progresso (somado a "jaFeito"). */
    private long baixarPara(String url, File dest, String id, long jaFeito, long totalAprox) throws IOException {
        HttpURLConnection c = abrirConexao(url);
        try {
            int st = c.getResponseCode();
            if (st != 200) throw new IOException("Erro " + st + " ao baixar");
            final long[] ultimo = { 0 };
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
                copiar(in, out, n -> {
                    if (cancelados.contains(id)) throw new CanceladoException();
                    if (n - ultimo[0] >= 256 * 1024) {
                        ultimo[0] = n;
                        JSObject p = new JSObject();
                        p.put("id", id);
                        p.put("feito", jaFeito + n);
                        p.put("total", totalAprox);
                        notifyListeners("progresso", p);
                    }
                });
            }
            return dest.length();
        } finally {
            c.disconnect();
        }
    }

    /**
     * O Instagram toca muitos Reels em duas partes (DASH): um arquivo só com a imagem e outro só com o som.
     * Baixa as duas e junta num MP4 só (sem recodificar: mesma qualidade e mesma duração), na pasta temporária.
     */
    @PluginMethod
    public void juntarDash(PluginCall call) {
        String video = call.getString("video");
        String audio = call.getString("audio");
        String nome = nomeSeguro(call.getString("nome", "video.mp4"));
        String id = call.getString("id", "");
        if (video == null) { call.reject("Sem a parte do vídeo"); return; }
        fila.execute(() -> {
            File fv = new File(getContext().getCacheDir(), "dash_v_" + nome);
            File fa = new File(getContext().getCacheDir(), "dash_a_" + nome);
            File saida = new File(getContext().getCacheDir(), nome);
            MediaMuxer mux = null;
            List<MediaExtractor> extratores = new ArrayList<>();
            try {
                long feito = baixarPara(video, fv, id, 0, -1);
                boolean temSom = audio != null && !audio.isEmpty();
                if (temSom) baixarPara(audio, fa, id, feito, -1);
                if (cancelados.remove(id)) throw new CanceladoException();

                mux = new MediaMuxer(saida.getAbsolutePath(), MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);
                List<int[]> faixas = new ArrayList<>(); // {índice no extrator da lista, faixa de saída}
                int maior = 1024 * 1024;
                for (File f : temSom ? new File[] { fv, fa } : new File[] { fv }) {
                    MediaExtractor ex = new MediaExtractor();
                    ex.setDataSource(f.getAbsolutePath());
                    boolean usado = false;
                    for (int t = 0; t < ex.getTrackCount(); t++) {
                        MediaFormat fmt = ex.getTrackFormat(t);
                        String mime = fmt.getString(MediaFormat.KEY_MIME);
                        if (mime == null) continue;
                        boolean quer = f == fv ? (mime.startsWith("video/") || (!temSom && mime.startsWith("audio/"))) : mime.startsWith("audio/");
                        if (!quer) continue;
                        ex.selectTrack(t);
                        if (fmt.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) maior = Math.max(maior, fmt.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE));
                        int saidaFaixa = mux.addTrack(fmt);
                        extratores.add(ex);
                        faixas.add(new int[] { extratores.size() - 1, saidaFaixa });
                        usado = true;
                        break; // uma faixa por arquivo
                    }
                    if (!usado) ex.release();
                }
                if (faixas.isEmpty()) throw new IOException("Arquivo do vídeo sem imagem");
                mux.start();
                ByteBuffer buf = ByteBuffer.allocate(Math.max(maior, 4 * 1024 * 1024));
                MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
                boolean[] acabou = new boolean[faixas.size()];
                // Intercala imagem e som pela ordem do tempo.
                while (true) {
                    int escolhido = -1;
                    long menor = Long.MAX_VALUE;
                    for (int k = 0; k < faixas.size(); k++) {
                        if (acabou[k]) continue;
                        long tempo = extratores.get(faixas.get(k)[0]).getSampleTime();
                        if (tempo < 0) { acabou[k] = true; continue; }
                        if (tempo < menor) { menor = tempo; escolhido = k; }
                    }
                    if (escolhido < 0) break;
                    MediaExtractor ex = extratores.get(faixas.get(escolhido)[0]);
                    buf.clear();
                    int tam = ex.readSampleData(buf, 0);
                    if (tam < 0) { acabou[escolhido] = true; continue; }
                    info.offset = 0;
                    info.size = tam;
                    info.presentationTimeUs = ex.getSampleTime();
                    info.flags = (ex.getSampleFlags() & MediaExtractor.SAMPLE_FLAG_SYNC) != 0 ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
                    mux.writeSampleData(faixas.get(escolhido)[1], buf, info);
                    ex.advance();
                }
                mux.stop();
                JSObject r = new JSObject();
                r.put("caminho", saida.getAbsolutePath());
                r.put("tamanho", saida.length());
                call.resolve(r);
            } catch (CanceladoException e) {
                cancelados.remove(id);
                saida.delete();
                call.reject("cancelado", "CANCELADO");
            } catch (Exception e) {
                saida.delete();
                call.reject("Não consegui juntar imagem e som: " + e.getMessage());
            } finally {
                for (MediaExtractor ex : extratores) { try { ex.release(); } catch (Exception ignored) {} }
                if (mux != null) { try { mux.release(); } catch (Exception ignored) {} }
                fv.delete();
                fa.delete();
            }
        });
    }

    /** Grava (ou acrescenta) um pedaço em base64 num arquivo da pasta temporária — usado para o MP3. */
    @PluginMethod
    public void gravarCache(PluginCall call) {
        String nome = call.getString("nome", "audio.mp3");
        String dados = call.getString("base64", "");
        boolean anexar = Boolean.TRUE.equals(call.getBoolean("anexar", false));
        fila.execute(() -> {
            File f = new File(getContext().getCacheDir(), nomeSeguro(nome));
            try (OutputStream out = new FileOutputStream(f, anexar)) {
                out.write(Base64.decode(dados, Base64.DEFAULT));
                JSObject r = new JSObject();
                r.put("caminho", f.getAbsolutePath());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Não consegui gravar: " + e.getMessage());
            }
        });
    }

    // ---------- Galeria ----------

    /** Move o arquivo da pasta temporária para a galeria: vídeo em Filmes/Salva Vídeo, MP3 em Música/Salva Vídeo. */
    @PluginMethod
    public void publicar(PluginCall call) {
        if (Build.VERSION.SDK_INT < 29 && getPermissionState("armazenamento") != PermissionState.GRANTED) {
            requestPermissionForAlias("armazenamento", call, "depoisDaPermissao");
            return;
        }
        fila.execute(() -> publicarAgora(call));
    }

    @PermissionCallback
    private void depoisDaPermissao(PluginCall call) {
        if (getPermissionState("armazenamento") == PermissionState.GRANTED) fila.execute(() -> publicarAgora(call));
        else call.reject("Sem permissão para gravar na memória do celular");
    }

    private void publicarAgora(PluginCall call) {
        String caminho = call.getString("caminho");
        String tipoPasta = call.getString("pasta", "video");
        boolean foto = "foto".equals(tipoPasta);
        boolean video = !foto && !"audio".equals(tipoPasta);
        String nome = nomeSeguro(call.getString("nome", foto ? "foto.jpg" : video ? "video.mp4" : "audio.mp3"));
        String mime = call.getString("mime", foto ? "image/jpeg" : video ? "video/mp4" : "audio/mpeg");
        File origem = caminho == null ? null : new File(caminho);
        if (origem == null || !origem.exists()) { call.reject("Arquivo temporário sumiu"); return; }
        // Vídeo em Filmes, MP3 em Música e fotos em Imagens (todos na pasta "Salva Vídeo").
        String raiz = foto ? Environment.DIRECTORY_PICTURES : video ? Environment.DIRECTORY_MOVIES : Environment.DIRECTORY_MUSIC;
        try {
            Uri uri;
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = getContext().getContentResolver();
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.MediaColumns.DISPLAY_NAME, nome);
                cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                cv.put(MediaStore.MediaColumns.RELATIVE_PATH, raiz + "/" + PASTA);
                cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri colecao = foto
                    ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : video
                    ? MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                    : MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
                uri = cr.insert(colecao, cv);
                if (uri == null) throw new IOException("A galeria recusou o arquivo");
                try (InputStream in = new FileInputStream(origem); OutputStream out = cr.openOutputStream(uri)) {
                    if (out == null) throw new IOException("A galeria recusou o arquivo");
                    copiar(in, out, null);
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
                    copiar(in, out, null);
                }
                MediaScannerConnection.scanFile(getContext(), new String[] { dest.getAbsolutePath() }, new String[] { mime }, null);
                uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", dest);
            }
            origem.delete();
            JSObject r = new JSObject();
            r.put("uri", uri.toString());
            r.put("pasta", raiz + "/" + PASTA);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Não consegui salvar na galeria: " + e.getMessage());
        }
    }

    @PluginMethod
    public void abrir(PluginCall call) {
        String uri = call.getString("uri");
        String mime = call.getString("mime", "video/mp4");
        try {
            Intent i = new Intent(Intent.ACTION_VIEW);
            i.setDataAndType(Uri.parse(uri), mime);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Nenhum app para abrir este arquivo");
        }
    }

    /** Abre o app do Instagram; sem ele, abre o site no navegador. */
    @PluginMethod
    public void abrirInstagram(PluginCall call) {
        try {
            Intent i = getContext().getPackageManager().getLaunchIntentForPackage("com.instagram.android");
            if (i == null) i = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.instagram.com/"));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("Não consegui abrir o Instagram");
        }
    }

    /** Abre o app do TikTok (versões do Brasil e internacional); sem ele, abre o site no navegador. */
    @PluginMethod
    public void abrirTikTok(PluginCall call) {
        String[] pacotes = { "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.zhiliaoapp.musically.go" };
        try {
            for (String p : pacotes) {
                Intent i = getContext().getPackageManager().getLaunchIntentForPackage(p);
                if (i != null) {
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    getActivity().startActivity(i);
                    call.resolve();
                    return;
                }
            }
            Intent web = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.tiktok.com/"));
            web.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(web);
            call.resolve();
        } catch (Exception e) {
            call.reject("Não consegui abrir o TikTok");
        }
    }

    // ---------- Vídeos de um perfil ----------

    /**
     * Lê os vídeos do perfil. Escuta a lista que a própria página pede ao TikTok (item_list: número, capa,
     * visualizações, foto) e junta com os links que aparecem na tela; depois rola até o fim (às vezes sobe um
     * pouco e desce de novo, para a página perceber que precisa carregar mais) e fecha a janela de "Entrar".
     * Devolve {itens, fim, api}; "fim" = o TikTok respondeu que não tem mais vídeos.
     * __USUARIO__ é trocado pelo perfil. Com window.__svSoGancho=1 só instala a escuta.
     */
    private static final String SCRIPT_PERFIL =
        "(function(){\n" +
        "var sv=window.__sv;\n" +
        "if(!sv){\n" +
        "sv=window.__sv={itens:{},ordem:[],fim:false,api:0};\n" +
        "var pega=function(j){try{\n" +
        "var l=j&&j.itemList;if(j&&j.hasMore===false)sv.fim=true;if(j&&j.cursor!=null&&l)sv.cursor=String(j.cursor);if(!l)return;sv.api++;sv.falhas=0;\n" +
        "l.forEach(function(it){var id=it&&it.id;if(!id||sv.itens[id])return;var ip=it.imagePost;var vd=it.video||{};\n" +
        "var cap=vd.cover||vd.originCover||vd.dynamicCover||'';\n" +
        "if(!cap&&ip&&ip.cover&&ip.cover.imageURL&&ip.cover.imageURL.urlList)cap=ip.cover.imageURL.urlList[0]||'';\n" +
        "var dono=(it.author&&it.author.uniqueId)||'__USUARIO__';\n" +
        "sv.itens[id]={id:String(id),url:'https://www.tiktok.com/@'+dono+'/'+(ip?'photo':'video')+'/'+id,tipo:ip?'photo':'video',capa:cap,views:it.stats&&it.stats.playCount!=null?String(it.stats.playCount):'',desc:it.desc||''};\n" +
        "sv.ordem.push(String(id));});\n" +
        "}catch(e){}};\n" +
        "var lista=function(u){return /\\/api\\/(post|creator)\\/item_list|\\/api\\/post\\/item/.test(String(u||''));};\n" +
        "var guarda=function(u){try{u=String(u||'');if(!sv.urlLista&&/\\/api\\/post\\/item_list/.test(u))sv.urlLista=new URL(u,location.href).href;}catch(e){}};\n" +
        "if(window.fetch){var f=window.fetch;window.fetch=function(a,b){var p=f.apply(this,arguments);try{var u=a&&a.url?a.url:a;guarda(u);if(lista(u))p.then(function(r){try{r.clone().json().then(pega,function(){});}catch(e){}},function(){});}catch(e){}return p;};}\n" +
        "var X=XMLHttpRequest.prototype,o=X.open,s=X.send;\n" +
        "X.open=function(m,u){this.__svu=u;guarda(u);return o.apply(this,arguments);};\n" +
        "X.send=function(){var x=this;try{if(lista(x.__svu))x.addEventListener('load',function(){try{pega(JSON.parse(x.responseText));}catch(e){}});}catch(e){}return s.apply(this,arguments);};\n" +
        "}\n" +
        "if(window.__svSoGancho)return '';\n" +
        "sv.passo=(sv.passo||0)+1;\n" +
        "if(!sv.urlLista&&sv.passo>=3){try{var dd=JSON.parse(document.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__').textContent);var uu=dd.__DEFAULT_SCOPE__['webapp.user-detail'].userInfo.user;\n" +
        "if(uu&&uu.secUid){var mt=(document.cookie.match(/(?:^|; )msToken=([^;]+)/)||[])[1]||'';var ln=navigator.language||'pt-BR';\n" +
        "var pr={aid:'1988',app_language:ln,app_name:'tiktok_web',browser_language:ln,browser_name:'Mozilla',browser_online:'true',browser_platform:navigator.platform||'Win32',browser_version:navigator.appVersion||'',channel:'tiktok_web',cookie_enabled:'true',count:'35',coverFormat:'2',cursor:'0',device_platform:'web_pc',focus_state:'true',from_page:'user',history_len:'2',is_fullscreen:'false',is_page_visible:'true',language:ln,os:'windows',priority_region:'',referer:'',region:'BR',screen_height:String(screen.height),screen_width:String(screen.width),secUid:uu.secUid,tz_name:(Intl.DateTimeFormat().resolvedOptions().timeZone||''),webcast_language:ln};\n" +
        "if(mt)pr.msToken=decodeURIComponent(mt);\n" +
        "sv.urlLista=location.origin+'/api/post/item_list/?'+new URLSearchParams(pr).toString();sv.origem='montada';}}catch(e){}}\n" +
        "if(sv.urlLista&&sv.cursor==null&&sv.passo>=4)sv.cursor='0';\n" +
        "if(sv.urlLista&&!sv.fim&&!sv.buscando&&sv.cursor!=null&&sv.cursor!==sv.pedido&&(sv.falhas||0)<4){sv.buscando=true;sv.pedido=sv.cursor;\n" +
        "try{var q=new URL(sv.urlLista);q.searchParams.set('cursor',sv.cursor);q.searchParams.set('count','35');['X-Bogus','X-Gnarly','_signature'].forEach(function(k){q.searchParams.delete(k);});\n" +
        "var cur=sv.cursor,x=new XMLHttpRequest();x.open('GET',q.href);x.withCredentials=true;sv.pedidos=(sv.pedidos||0)+1;\n" +
        "x.onloadend=function(){sv.buscando=false;try{sv.status=x.status+'/'+String(x.responseText||'').length;}catch(e){sv.status=String(x.status);}if(sv.cursor===cur){sv.falhas=(sv.falhas||0)+1;sv.pedido=null;}};x.send();}catch(e){sv.buscando=false;}}\n" +
        "var out=[],vistos={},tela={};\n" +
        "document.querySelectorAll('a[href*=\"/video/\"],a[href*=\"/photo/\"]').forEach(function(a){\n" +
        "var m=a.href.match(/\\/(video|photo)\\/(\\d+)/);if(!m||tela[m[2]])return;\n" +
        "var img=a.querySelector('img');var v=a.querySelector('[data-e2e=\"video-views\"]');var api=sv.itens[m[2]];\n" +
        "tela[m[2]]={id:m[2],url:a.href.split('?')[0],tipo:m[1],capa:(img&&(img.currentSrc||img.src))||(api&&api.capa)||'',views:(v&&v.textContent)||(api&&api.views)||'',desc:(api&&api.desc)||''};\n" +
        "if(!api){vistos[m[2]]=1;out.push(tela[m[2]]);}});\n" +
        "sv.ordem.forEach(function(id){if(vistos[id])return;vistos[id]=1;var t=tela[id],a=sv.itens[id];\n" +
        "out.push(t?{id:id,url:t.url,tipo:t.tipo,capa:a.capa||t.capa,views:t.views||a.views,desc:a.desc}:a);});\n" +
        "try{var fx=document.querySelector('[data-e2e=\"modal-close-inner-button\"],[data-e2e=\"modal-close-button\"]');if(fx)fx.click();}catch(e){}\n" +
        "if(sv.passo%3===0){window.scrollBy(0,-1500);}\n" +
        "else{var its=document.querySelectorAll('[data-e2e=\"user-post-item\"],a[href*=\"/video/\"],a[href*=\"/photo/\"]');\n" +
        "if(its.length){try{its[its.length-1].scrollIntoView({block:'end'});}catch(e){}}\n" +
        "window.scrollTo(0,Math.max(document.body?document.body.scrollHeight:0,document.documentElement.scrollHeight));}\n" +
        "var verif=!!document.querySelector('[id*=\"captcha\"],[class*=\"captcha\"],[class*=\"Captcha\"]');var login=!!document.querySelector('[data-e2e=\"modal-close-inner-button\"],[id*=\"login-modal\"],[class*=\"LoginModal\"]');\n" +
        "return JSON.stringify({itens:out,fim:sv.fim,api:sv.api,diag:{lista:sv.urlLista?(sv.origem||'página'):'nenhuma',respostas:sv.api||0,pedidos:sv.pedidos||0,falhas:sv.falhas||0,status:sv.status||'',verificacao:verif,login:login,tela:Object.keys(tela).length}});\n" +
        "})()\n";

    private WebView navPerfil = null;

    /**
     * Abre a página pública do perfil num navegador escondido (atrás da tela do app), como uma pessoa abrindo
     * o perfil, e vai juntando os vídeos que aparecem. Manda "perfilItens" a cada passo e termina quando
     * chega em "max" vídeos, quando a lista para de crescer ou depois de 50 s.
     */
    @PluginMethod
    public void perfilVideos(PluginCall call) {
        String usuario = call.getString("usuario", "").replaceAll("[^\\w.\\-]", "");
        int max = call.getInt("max", 5000);
        String id = call.getString("id", "");
        if (usuario.isEmpty()) { call.reject("Sem perfil"); return; }
        String script = SCRIPT_PERFIL.replace("__USUARIO__", usuario);
        String gancho = "window.__svSoGancho=1;" + script + ";window.__svSoGancho=0;";
        getActivity().runOnUiThread(() -> {
            devolverCookiesTikTok();
            fecharNavPerfil();
            WebView w = new WebView(getContext());
            navPerfil = w;
            WebSettings s = w.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setUserAgentString(UA);
            s.setMediaPlaybackRequiresUserGesture(true);
            s.setUseWideViewPort(true);
            s.setLoadWithOverviewMode(true);
            w.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    // Não deixa a página abrir o app do TikTok nem outra coisa fora do navegador escondido.
                    String sc = r.getUrl().getScheme();
                    return sc == null || !(sc.equals("https") || sc.equals("http"));
                }
                @Override
                public void onPageCommitVisible(WebView v, String url) { v.evaluateJavascript(gancho, null); }
                @Override
                public void onPageFinished(WebView v, String url) { v.evaluateJavascript(gancho, null); }
            });
            ViewGroup raiz = getActivity().findViewById(android.R.id.content);
            raiz.addView(w, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

            Handler h = new Handler(Looper.getMainLooper());
            long inicio = System.currentTimeMillis();
            int[] ultimo = { -1 };
            int[] parado = { 0 };
            boolean[] feito = { false };
            JSArray[] ultimos = { new JSArray() };
            JSObject[] diag = { new JSObject() };
            // Garantia: em 4 min e 10 s termina de qualquer jeito (perfil enorme ou página travada).
            h.postDelayed(() -> {
                if (feito[0]) return;
                feito[0] = true;
                if (navPerfil == w) fecharNavPerfil();
                JSObject r = new JSObject();
                r.put("itens", ultimos[0]);
                r.put("fim", false);
                call.resolve(r);
            }, 250000);
            // A escuta precisa entrar antes de a página pedir a lista: instala várias vezes no começo.
            for (int i = 1; i <= 24; i++) h.postDelayed(() -> { if (navPerfil == w && !feito[0]) w.evaluateJavascript(gancho, null); }, i * 250L);
            Runnable passo = new Runnable() {
                @Override
                public void run() {
                    if (feito[0]) return;
                    if (navPerfil != w) { feito[0] = true; call.reject("cancelado", "CANCELADO"); return; }
                    w.evaluateJavascript(script, valor -> {
                        if (feito[0]) return;
                        JSArray itens = new JSArray();
                        boolean acabou = false;
                        try {
                            Object t = new JSONTokener(valor).nextValue();
                            if (t instanceof String && !((String) t).isEmpty()) {
                                JSONObject o = new JSONObject((String) t);
                                JSONArray l = o.optJSONArray("itens");
                                if (l != null) itens = new JSArray(l.toString());
                                acabou = o.optBoolean("fim", false);
                                JSONObject dg = o.optJSONObject("diag");
                                if (dg != null) diag[0] = new JSObject(dg.toString());
                            }
                        } catch (Exception ignored) {}
                        int n = itens.length();
                        if (n > 0 || ultimos[0].length() == 0) ultimos[0] = itens;
                        if (n == ultimo[0]) parado[0]++; else parado[0] = 0;
                        ultimo[0] = n;
                        JSObject p = new JSObject();
                        p.put("id", id);
                        p.put("itens", itens);
                        p.put("diag", diag[0]);
                        notifyListeners("perfilItens", p);
                        long passou = System.currentTimeMillis() - inicio;
                        // Termina quando: chegou no limite; o TikTok disse que acabou; a lista parou de crescer
                        // por 15 s; nada apareceu em 21 s; ou passou de 4 min.
                        boolean fim = n >= max || (acabou && parado[0] >= 2) || (n > 0 && parado[0] >= 10)
                            || (n == 0 && parado[0] >= 14) || passou > 240000;
                        if (fim) {
                            feito[0] = true;
                            fecharNavPerfil();
                            JSObject r = new JSObject();
                            r.put("itens", ultimos[0]);
                            r.put("fim", acabou);
                            r.put("diag", diag[0]);
                            call.resolve(r);
                        } else {
                            h.postDelayed(this, 1500);
                        }
                    });
                }
            };
            w.loadUrl("https://www.tiktok.com/@" + usuario);
            h.postDelayed(passo, 4000);
        });
    }

    // ---------- Página aberta num navegador de verdade (Instagram) ----------

    private static final String UA_CELULAR =
        "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private WebView navPagina = null;

    /**
     * Abre a página num navegador escondido (atrás da tela do app), como uma pessoa abrindo o link, e devolve o
     * HTML depois de carregar. O Instagram só entrega o post pronto para um navegador de verdade.
     * Termina em no máximo "limite" ms (padrão 25 s).
     */
    @PluginMethod
    public void paginaNavegador(PluginCall call) {
        String url = call.getString("url");
        int espera = call.getInt("espera", 2500);
        int limite = call.getInt("limite", 25000);
        if (url == null || !url.startsWith("https://")) { call.reject("Endereço inválido"); return; }
        getActivity().runOnUiThread(() -> {
            fecharNavPagina();
            WebView w = new WebView(getContext());
            navPagina = w;
            WebSettings s = w.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setUserAgentString(UA_CELULAR);
            s.setMediaPlaybackRequiresUserGesture(true);
            Handler h = new Handler(Looper.getMainLooper());
            boolean[] feito = { false };
            Runnable ler = () -> {
                if (feito[0] || navPagina != w) return;
                w.evaluateJavascript("document.documentElement.outerHTML", valor -> {
                    if (feito[0]) return;
                    feito[0] = true;
                    String html = "";
                    try {
                        Object t = new JSONTokener(valor).nextValue();
                        if (t instanceof String) html = (String) t;
                    } catch (Exception ignored) {}
                    JSObject r = new JSObject();
                    r.put("url", w.getUrl());
                    r.put("texto", html);
                    fecharNavPagina();
                    call.resolve(r);
                });
            };
            w.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    String sc = r.getUrl().getScheme();
                    return sc == null || !(sc.equals("https") || sc.equals("http"));
                }

                @Override
                public void onPageFinished(WebView v, String u) {
                    h.postDelayed(ler, espera);
                }
            });
            ViewGroup raiz = getActivity().findViewById(android.R.id.content);
            raiz.addView(w, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            h.postDelayed(() -> {
                if (feito[0]) return;
                ler.run();
                // Se nem a leitura responder, desiste.
                h.postDelayed(() -> {
                    if (feito[0]) return;
                    feito[0] = true;
                    fecharNavPagina();
                    call.reject("A página demorou demais");
                }, 3000);
            }, limite);
            w.loadUrl(url);
        });
    }

    /**
     * Abre a página do post num navegador escondido, deixa o vídeo tocar SEM SOM e anota os endereços de
     * vídeo (.mp4) que a própria página carrega. Termina quando acha um vídeo inteiro (com áudio), quando a
     * página mostra os dados do vídeo, ou no limite. Devolve o HTML, o endereço final e os vídeos vistos.
     */
    private static final String SCRIPT_VIDEO =
        "(function(){var vs=[].slice.call(document.querySelectorAll('video'));" +
        "vs.forEach(function(v){v.muted=true;v.volume=0;try{var p=v.play();if(p&&p.catch)p.catch(function(){});}catch(e){}});" +
        // Fotos do post (não as de perfil nem as miniaturas): a maior de cada <img>, pelo srcset; ficam só as
        // imagens do tamanho da maior imagem da página.
        "var cand=[],maior=0;[].slice.call(document.querySelectorAll('img')).forEach(function(i){var m=i.currentSrc||i.src||'';" +
        "var best=0;(i.getAttribute('srcset')||'').split(',').forEach(function(p){var a=p.trim().split(/\\s+/);var w=parseInt(a[1])||0;if(w>best){best=w;m=a[0];}});" +
        "if(!/cdninstagram|fbcdn/.test(m)||!/\\/t51\\./.test(m)||/2885-19|s150x150|s320x320/.test(m))return;" +
        "var lw=i.getBoundingClientRect().width;if(lw>maior)maior=lw;cand.push([m,lw]);});" +
        "var im=[];cand.forEach(function(c){if(c[1]>=maior*0.7&&im.indexOf(c[0])<0)im.push(c[0]);});" +
        "return JSON.stringify({imgs:im,src:vs.map(function(v){return v.currentSrc||v.src||'';})," +
        "temDados:/video_versions|video_url/.test(document.documentElement.innerHTML)});})()";

    @PluginMethod
    public void capturarVideo(PluginCall call) {
        String url = call.getString("url");
        int limite = call.getInt("limite", 20000);
        if (url == null || !url.startsWith("https://")) { call.reject("Endereço inválido"); return; }
        getActivity().runOnUiThread(() -> {
            fecharNavPagina();
            WebView w = new WebView(getContext());
            navPagina = w;
            WebSettings s = w.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setUserAgentString(UA_CELULAR);
            s.setMediaPlaybackRequiresUserGesture(false); // o vídeo começa sozinho, mas o script tira o som
            List<String> vistos = Collections.synchronizedList(new ArrayList<>());
            List<String> imagens = Collections.synchronizedList(new ArrayList<>());
            Handler h = new Handler(Looper.getMainLooper());
            long inicio = System.currentTimeMillis();
            boolean[] feito = { false };
            Runnable[] passo = new Runnable[1];
            Runnable terminar = () -> {
                if (feito[0]) return;
                w.evaluateJavascript("document.documentElement.outerHTML", valor -> {
                    if (feito[0]) return;
                    feito[0] = true;
                    String html = "";
                    try {
                        Object t = new JSONTokener(valor).nextValue();
                        if (t instanceof String) html = (String) t;
                    } catch (Exception ignored) {}
                    JSArray midias = new JSArray();
                    synchronized (vistos) { for (String v : vistos) midias.put(v); }
                    JSArray imgs = new JSArray();
                    synchronized (imagens) { for (String v : imagens) imgs.put(v); }
                    JSObject r = new JSObject();
                    r.put("url", w.getUrl());
                    r.put("texto", html);
                    r.put("midias", midias);
                    r.put("imagens", imgs);
                    fecharNavPagina();
                    call.resolve(r);
                });
            };
            passo[0] = () -> {
                if (feito[0] || navPagina != w) return;
                w.evaluateJavascript(SCRIPT_VIDEO, valor -> {
                    if (feito[0]) return;
                    boolean temDados = false;
                    try {
                        Object t = new JSONTokener(valor).nextValue();
                        if (t instanceof String) {
                            org.json.JSONObject o = new org.json.JSONObject((String) t);
                            temDados = o.optBoolean("temDados");
                            JSONArray im = o.optJSONArray("imgs");
                            if (im != null) for (int i = 0; i < im.length(); i++) {
                                String u = im.optString(i);
                                if (u.startsWith("http") && !imagens.contains(u)) imagens.add(u);
                            }
                            JSONArray src = o.optJSONArray("src");
                            if (src != null) for (int i = 0; i < src.length(); i++) {
                                String u = src.optString(i);
                                if (u.startsWith("http") && !vistos.contains(u)) vistos.add(u);
                            }
                        }
                    } catch (Exception ignored) {}
                    boolean inteiro = false;
                    synchronized (vistos) { for (String v : vistos) if (!v.contains("bytestart")) inteiro = true; }
                    if (temDados || inteiro || System.currentTimeMillis() - inicio > limite) terminar.run();
                    else h.postDelayed(passo[0], 800);
                });
            };
            w.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    String sc = r.getUrl().getScheme();
                    return sc == null || !(sc.equals("https") || sc.equals("http"));
                }

                @Override
                public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                    // Só anota os endereços de vídeo que a página pede; quem carrega é o próprio navegador.
                    String u = r.getUrl().toString();
                    String host = r.getUrl().getHost() == null ? "" : r.getUrl().getHost();
                    if ((host.endsWith("cdninstagram.com") || host.endsWith("fbcdn.net")) && u.contains(".mp4") && !vistos.contains(u)) vistos.add(u);
                    return null;
                }
            });
            ViewGroup raiz = getActivity().findViewById(android.R.id.content);
            raiz.addView(w, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            w.loadUrl(url);
            h.postDelayed(passo[0], 2500);
            // Garantia: termina de qualquer jeito (se nem a leitura responder, desiste).
            h.postDelayed(() -> {
                if (feito[0]) return;
                terminar.run();
                h.postDelayed(() -> {
                    if (feito[0]) return;
                    feito[0] = true;
                    fecharNavPagina();
                    call.reject("A página demorou demais");
                }, 3000);
            }, limite + 4000);
        });
    }

    // ---------- Entrar no Instagram (uma vez) ----------

    private LinearLayout telaLogin = null;
    private WebView navLogin = null;

    private static boolean logadoInstagram() {
        String c = android.webkit.CookieManager.getInstance().getCookie("https://www.instagram.com/");
        return c != null && c.contains("sessionid=");
    }

    private void avisarLogin() {
        JSObject r = new JSObject();
        r.put("logado", logadoInstagram());
        notifyListeners("instagram", r);
    }

    /**
     * Abre a página oficial de login do Instagram por cima do app. A pessoa entra na própria conta, na página
     * do Instagram; o app não lê a senha. Os cookies ficam no navegador do app e os navegadores escondidos
     * (que abrem os posts) passam a ver o Instagram como essa conta.
     */
    @PluginMethod
    public void entrarInstagram(PluginCall call) {
        abrirTela(call, "https://www.instagram.com/accounts/login/", "Entre na sua conta do Instagram", "Fechar", UA_CELULAR, "instagram");
    }

    /**
     * O TikTok às vezes mostra uma verificação (arrastar a peça) para o navegador escondido que lê o perfil, e
     * aí a lista vem vazia. Abre a mesma página por cima do app para a PESSOA resolver; depois de "Pronto" o app
     * busca de novo (os cookies ficam no navegador do app, igual ao login do Instagram).
     */
    @PluginMethod
    public void verificarTikTok(PluginCall call) {
        String usuario = call.getString("usuario", "").replaceAll("[^\\w.\\-]", "");
        abrirTela(call, "https://www.tiktok.com/@" + usuario, "Resolva a verificação do TikTok", "Pronto", UA, "tiktok");
    }

    private String tipoTela = "";

    private void abrirTela(PluginCall call, String url, String textoTitulo, String textoBotao, String ua, String tipo) {
        getActivity().runOnUiThread(() -> {
            if (telaLogin != null) { call.resolve(); return; }
            tipoTela = tipo;
            if ("tiktok".equals(tipo)) devolverCookiesTikTok();
            LinearLayout tela = new LinearLayout(getContext());
            tela.setOrientation(LinearLayout.VERTICAL);
            tela.setBackgroundColor(Color.parseColor("#0B0D14"));
            tela.setFitsSystemWindows(true);
            tela.setClickable(true);

            LinearLayout barra = new LinearLayout(getContext());
            barra.setOrientation(LinearLayout.HORIZONTAL);
            barra.setGravity(Gravity.CENTER_VERTICAL);
            int p = (int) (12 * getContext().getResources().getDisplayMetrics().density);
            barra.setPadding(p, p, p, p);
            TextView titulo = new TextView(getContext());
            titulo.setText(textoTitulo);
            titulo.setTextColor(Color.WHITE);
            titulo.setTextSize(16);
            barra.addView(titulo, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));
            Button fechar = new Button(getContext());
            fechar.setText(textoBotao);
            fechar.setOnClickListener(v -> fecharTelaLogin());
            barra.addView(fechar);
            tela.addView(barra, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));

            WebView w = new WebView(getContext());
            WebSettings s = w.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setUserAgentString(ua);
            s.setBuiltInZoomControls(true);
            s.setDisplayZoomControls(false);
            w.setWebViewClient(new WebViewClient() {
                @Override
                public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    String sc = r.getUrl().getScheme();
                    return sc == null || !(sc.equals("https") || sc.equals("http"));
                }

                @Override
                public void onPageFinished(WebView v, String u) {
                    android.webkit.CookieManager.getInstance().flush();
                    if ("instagram".equals(tipoTela)) avisarLogin();
                }
            });
            tela.addView(w, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));
            ViewGroup raiz = getActivity().findViewById(android.R.id.content);
            raiz.addView(tela, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
            telaLogin = tela;
            navLogin = w;
            w.loadUrl(url);
            call.resolve();
        });
    }

    private void fecharTelaLogin() {
        if (telaLogin == null) return;
        try {
            ViewGroup pai = (ViewGroup) telaLogin.getParent();
            if (pai != null) pai.removeView(telaLogin);
            navLogin.stopLoading();
            navLogin.destroy();
        } catch (Exception ignored) {}
        telaLogin = null;
        navLogin = null;
        android.webkit.CookieManager.getInstance().flush();
        if ("tiktok".equals(tipoTela)) { guardarCookiesTikTok(); notifyListeners("verificacao", new JSObject()); }
        else avisarLogin();
        tipoTela = "";
    }

    /** Fecha a tela de login, se estiver aberta (o botão voltar do Android chama isto primeiro). */
    @PluginMethod
    public void fecharLogin(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean aberta = telaLogin != null;
            fecharTelaLogin();
            JSObject r = new JSObject();
            r.put("fechou", aberta);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void statusInstagram(PluginCall call) {
        JSObject r = new JSObject();
        r.put("logado", logadoInstagram());
        call.resolve(r);
    }

    /** Sai da conta: apaga os cookies do navegador do app. */
    @PluginMethod
    public void sairInstagram(PluginCall call) {
        getActivity().runOnUiThread(() -> android.webkit.CookieManager.getInstance().removeAllCookies(ok -> {
            android.webkit.CookieManager.getInstance().flush();
            avisarLogin();
            call.resolve();
        }));
    }

    private void fecharNavPagina() {
        WebView w = navPagina;
        navPagina = null;
        if (w == null) return;
        try {
            ViewGroup pai = (ViewGroup) w.getParent();
            if (pai != null) pai.removeView(w);
            w.stopLoading();
            w.destroy();
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void pararPerfil(PluginCall call) {
        getActivity().runOnUiThread(() -> { fecharNavPerfil(); call.resolve(); });
    }

    // ---------- Liberação do TikTok guardada entre aberturas do app ----------
    // Parte dos cookies que o TikTok dá depois da verificação é "de sessão" (sem data de validade) e o Android os
    // descarta quando o app fecha; aí a verificação voltava toda vez. O app guarda os cookies do TikTok e, ao abrir
    // um perfil, devolve os que sumiram, agora com validade de 30 dias.
    private static final String TT = "https://www.tiktok.com";

    private android.content.SharedPreferences prefs() {
        return getContext().getSharedPreferences("baixador", android.content.Context.MODE_PRIVATE);
    }

    private void guardarCookiesTikTok() {
        android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance();
        // Junta com o que já estava guardado: o que existe agora vale mais; o que sumiu continua guardado.
        java.util.LinkedHashMap<String, String> m = new java.util.LinkedHashMap<>();
        for (String fonte : new String[] { prefs().getString("ttCookies", null), cm.getCookie(TT) }) {
            if (fonte == null) continue;
            for (String p : fonte.split(";")) {
                int i = p.indexOf('=');
                if (i > 0) m.put(p.substring(0, i).trim(), p.substring(i + 1).trim());
            }
        }
        if (!m.isEmpty()) {
            StringBuilder b = new StringBuilder();
            for (java.util.Map.Entry<String, String> e : m.entrySet()) b.append(b.length() > 0 ? "; " : "").append(e.getKey()).append('=').append(e.getValue());
            prefs().edit().putString("ttCookies", b.toString()).apply();
        }
        cm.flush();
    }

    private void devolverCookiesTikTok() {
        String salvo = prefs().getString("ttCookies", null);
        if (salvo == null) return;
        android.webkit.CookieManager cm = android.webkit.CookieManager.getInstance();
        String agora = cm.getCookie(TT);
        Set<String> tem = new java.util.HashSet<>();
        if (agora != null) for (String p : agora.split(";")) {
            int i = p.indexOf('=');
            if (i > 0) tem.add(p.substring(0, i).trim());
        }
        for (String p : salvo.split(";")) {
            int i = p.indexOf('=');
            if (i <= 0) continue;
            String nome = p.substring(0, i).trim();
            if (nome.isEmpty() || tem.contains(nome)) continue;
            cm.setCookie(TT, nome + "=" + p.substring(i + 1).trim() + "; Domain=.tiktok.com; Path=/; Max-Age=2592000; Secure");
        }
        cm.flush();
    }

    private void fecharNavPerfil() {
        // Guarda os cookies do TikTok (inclui a liberação da verificação) para a próxima vez.
        guardarCookiesTikTok();
        WebView w = navPerfil;
        navPerfil = null;
        if (w == null) return;
        try {
            ViewGroup pai = (ViewGroup) w.getParent();
            if (pai != null) pai.removeView(w);
            w.stopLoading();
            w.destroy();
        } catch (Exception ignored) {}
    }

    /** Apaga o que sobrou na pasta temporária (downloads interrompidos). */
    @PluginMethod
    public void limparCache(PluginCall call) {
        fila.execute(() -> {
            File[] fs = getContext().getCacheDir().listFiles();
            if (fs != null) for (File f : fs) {
                String n = f.getName();
                if (f.isFile() && !n.startsWith("rapido_") && (n.endsWith(".mp4") || n.endsWith(".mp3") || n.endsWith(".m4a"))) f.delete();
            }
            call.resolve();
        });
    }
}
