package io.github.andersonrocharsrr_code.baixar;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.IBinder;
import android.provider.MediaStore;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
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
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * "Baixar rápido": baixa o vídeo do TikTok em segundo plano, sem abrir o app.
 * Lê a página do vídeo (igual ao app: JSON __UNIVERSAL_DATA_FOR_REHYDRATION__, a maior resolução primeiro),
 * com o tikwm.com de reserva; baixa o arquivo sem marca d'água e salva em Filmes › Salva Vídeo.
 * O progresso fica na notificação; no fim, tocar na notificação abre o vídeo.
 * Post de fotos (precisa montar o vídeo) e falhas abrem o app normal com o link.
 * Cada vídeo salvo fica guardado para o app pôr no Histórico quando for aberto (BaixadorPlugin.rapidos).
 */
public class RapidoService extends Service {

    private static final String UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final String CANAL = "baixar_rapido";
    private static final int ID_SERVICO = 7101;
    static final String PREF_FEITOS = "rapidosFeitos";

    private final ExecutorService fila = Executors.newSingleThreadExecutor();
    private final AtomicInteger pendentes = new AtomicInteger();
    private final AtomicInteger proximoId = new AtomicInteger(7200);
    private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
    private NotificationManager nm;

    /** Primeiro link do TikTok no texto compartilhado (ou null). */
    static String linkDoTikTok(String texto) {
        if (texto == null) return null;
        Matcher m = Pattern.compile("https?://(?:[\\w-]+\\.)*tiktok\\.com/[^\\s\"'<>]*", Pattern.CASE_INSENSITIVE).matcher(texto);
        if (!m.find()) return null;
        return m.group().replaceAll("[).,;!]+$", "");
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CANAL) == null) {
            NotificationChannel c = new NotificationChannel(CANAL, "Baixar rápido", NotificationManager.IMPORTANCE_LOW);
            c.setDescription("Progresso dos vídeos baixados pelo Compartilhar");
            nm.createNotificationChannel(c);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String link = intent == null ? null : intent.getStringExtra("link");
        Notification n = base("Baixando vídeo…", "Salva Vídeo").setProgress(0, 0, true).build();
        if (Build.VERSION.SDK_INT >= 29) {
            ServiceCompat.startForeground(this, ID_SERVICO, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(ID_SERVICO, n);
        }
        if (link == null) { pararSeAcabou(); return START_NOT_STICKY; }
        pendentes.incrementAndGet();
        fila.execute(() -> {
            try { baixar(link); } finally { if (pendentes.decrementAndGet() == 0) pararSeAcabou(); }
        });
        return START_NOT_STICKY;
    }

    private void pararSeAcabou() {
        if (pendentes.get() > 0) return;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private NotificationCompat.Builder base(String titulo, String texto) {
        return new NotificationCompat.Builder(this, CANAL)
            .setSmallIcon(R.drawable.ic_notif_baixar)
            .setContentTitle(titulo)
            .setContentText(texto)
            .setOnlyAlertOnce(true)
            .setSilent(true);
    }

    private void mostrarProgresso(String autor, int pct) {
        String quem = autor == null || autor.isEmpty() ? "TikTok" : "@" + autor;
        NotificationCompat.Builder b = base("Baixando vídeo de " + quem, pct < 0 ? "Procurando o vídeo…" : pct + "%")
            .setOngoing(true)
            .setProgress(100, Math.max(0, pct), pct < 0);
        nm.notify(ID_SERVICO, b.build());
    }

    // ---------- O trabalho ----------

    private static class Info {
        String id = "", autor = "", nome = "", desc = "", capa = "", avatar = "";
        boolean foto = false;
        final List<String> urls = new ArrayList<>();
    }

    private void baixar(String link) {
        Info info = null;
        try {
            mostrarProgresso("", -1);
            info = lerVideo(link);
            if (info == null || info.foto || info.urls.isEmpty()) { abrirNoApp(link, info != null && info.foto ? "Post de fotos" : null); return; }
            mostrarProgresso(info.autor, 0);
            String nome = "tiktok_" + seguro(info.autor.isEmpty() ? "video" : info.autor, 30) + "_" + (info.id.isEmpty() ? System.currentTimeMillis() : info.id) + ".mp4";
            File tmp = new File(getCacheDir(), "rapido_" + nome);
            long tamanho = baixarArquivo(info, tmp);
            Uri uri = salvarNaGaleria(tmp, nome);
            tmp.delete();
            guardarNoHistorico(info, uri, tamanho);
            avisarPronto(info, uri);
        } catch (Exception e) {
            abrirNoApp(link, e.getMessage());
        }
    }

    private Info lerVideo(String link) {
        String fim = link;
        try {
            HttpURLConnection c = abrir(link);
            fim = c.getURL().toString();
            Info i = lerPagina(ler(c));
            if (i != null) return i;
            Matcher m = Pattern.compile("/(?:video|photo|v)/(\\d{8,25})").matcher(fim);
            if (m.find()) {
                i = lerPagina(ler(abrir("https://www.tiktok.com/@i/video/" + m.group(1))));
                if (i != null) return i;
            }
        } catch (Exception ignorado) {}
        try {
            return lerTikwm(ler(abrir("https://www.tikwm.com/api/?hd=1&url=" + URLEncoder.encode(fim, "UTF-8"))));
        } catch (Exception e) {
            return null;
        }
    }

    private static Info lerPagina(String html) {
        try {
            Matcher m = Pattern.compile("<script[^>]+id=\"__UNIVERSAL_DATA_FOR_REHYDRATION__\"[^>]*>([\\s\\S]*?)</script>").matcher(html);
            if (!m.find()) return null;
            JSONObject esc = new JSONObject(m.group(1)).optJSONObject("__DEFAULT_SCOPE__");
            if (esc == null) return null;
            JSONObject det = esc.optJSONObject("webapp.video-detail");
            if (det == null) det = esc.optJSONObject("webapp.reflow.video.detail");
            JSONObject it = det == null ? null : det.optJSONObject("itemInfo");
            it = it == null ? null : it.optJSONObject("itemStruct");
            if (it == null || it.optString("id").isEmpty()) return null;
            Info i = new Info();
            i.id = it.optString("id");
            JSONObject a = it.optJSONObject("author");
            if (a != null) {
                i.autor = a.optString("uniqueId");
                i.nome = a.optString("nickname");
                i.avatar = a.optString("avatarThumb", a.optString("avatarMedium"));
            }
            i.desc = it.optString("desc");
            JSONObject ip = it.optJSONObject("imagePost");
            JSONArray imgs = ip == null ? null : ip.optJSONArray("images");
            i.foto = imgs != null && imgs.length() > 0;
            JSONObject v = it.optJSONObject("video");
            if (v == null) return i;
            i.capa = v.optString("cover", v.optString("originCover"));
            // Versões: a maior resolução primeiro; empatou, a de mais qualidade (bitrate). Igual ao app.
            List<long[]> ordem = new ArrayList<>();
            List<List<String>> listas = new ArrayList<>();
            JSONArray br = v.optJSONArray("bitrateInfo");
            for (int k = 0; br != null && k < br.length(); k++) {
                JSONObject b = br.optJSONObject(k);
                JSONObject p = b == null ? null : b.optJSONObject("PlayAddr");
                JSONArray ul = p == null ? null : p.optJSONArray("UrlList");
                if (ul == null || ul.length() == 0) continue;
                List<String> l = new ArrayList<>();
                for (int u = 0; u < ul.length(); u++) if (!ul.optString(u).isEmpty()) l.add(ul.optString(u));
                if (l.isEmpty()) continue;
                ordem.add(new long[] { p.optLong("Height"), b.optLong("Bitrate"), listas.size() });
                listas.add(l);
            }
            if (!v.optString("playAddr").isEmpty()) {
                List<String> l = new ArrayList<>();
                l.add(v.optString("playAddr"));
                ordem.add(new long[] { v.optLong("height"), 0, listas.size() });
                listas.add(l);
            }
            ordem.sort((x, y) -> x[0] != y[0] ? Long.compare(y[0], x[0]) : Long.compare(y[1], x[1]));
            for (long[] o : ordem) for (String u : listas.get((int) o[2])) if (!i.urls.contains(u)) i.urls.add(u);
            return i;
        } catch (Exception e) {
            return null;
        }
    }

    private static Info lerTikwm(String json) {
        try {
            JSONObject r = new JSONObject(json);
            if (r.optInt("code", -1) != 0) return null;
            JSONObject d = r.optJSONObject("data");
            if (d == null) return null;
            Info i = new Info();
            i.id = d.optString("id");
            JSONObject a = d.optJSONObject("author");
            if (a != null) { i.autor = a.optString("unique_id"); i.nome = a.optString("nickname"); i.avatar = abs(a.optString("avatar")); }
            i.desc = d.optString("title");
            i.capa = abs(d.optString("origin_cover", d.optString("cover")));
            JSONArray imgs = d.optJSONArray("images");
            i.foto = imgs != null && imgs.length() > 0;
            if (!d.optString("hdplay").isEmpty()) i.urls.add(abs(d.optString("hdplay")));
            if (!d.optString("play").isEmpty()) i.urls.add(abs(d.optString("play")));
            return i;
        } catch (Exception e) {
            return null;
        }
    }

    private static String abs(String u) {
        if (u == null || u.isEmpty()) return "";
        return u.startsWith("http") ? u : "https://www.tikwm.com" + u;
    }

    private long baixarArquivo(Info info, File dest) throws IOException {
        String erro = "O TikTok não liberou o arquivo";
        for (String u : info.urls) {
            HttpURLConnection c = null;
            try {
                c = abrir(u);
                int st = c.getResponseCode();
                String tipo = c.getContentType() == null ? "" : c.getContentType();
                if (st != 200 || tipo.startsWith("text/")) { erro = "Erro " + st + " ao baixar"; continue; }
                long total = c.getContentLengthLong();
                byte[] b = new byte[64 * 1024];
                long feito = 0;
                int ultimoPct = -1, n;
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
                    while ((n = in.read(b)) > 0) {
                        out.write(b, 0, n);
                        feito += n;
                        if (total > 0) {
                            int pct = (int) (feito * 100 / total);
                            if (pct - ultimoPct >= 3) { ultimoPct = pct; mostrarProgresso(info.autor, pct); }
                        }
                    }
                }
                if (dest.length() < 10 * 1024) { erro = "Arquivo vazio"; continue; }
                return dest.length();
            } catch (IOException e) {
                erro = "Falha na conexão";
            } finally {
                if (c != null) c.disconnect();
            }
        }
        dest.delete();
        throw new IOException(erro);
    }

    private Uri salvarNaGaleria(File origem, String nome) throws IOException {
        if (Build.VERSION.SDK_INT < 29) throw new IOException("Android antigo: salve pelo app");
        ContentResolver cr = getContentResolver();
        ContentValues cv = new ContentValues();
        cv.put(MediaStore.MediaColumns.DISPLAY_NAME, nome);
        cv.put(MediaStore.MediaColumns.MIME_TYPE, "video/mp4");
        cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/Salva Vídeo");
        cv.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = cr.insert(MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), cv);
        if (uri == null) throw new IOException("A galeria recusou o arquivo");
        try (InputStream in = new FileInputStream(origem); OutputStream out = cr.openOutputStream(uri)) {
            if (out == null) throw new IOException("A galeria recusou o arquivo");
            byte[] b = new byte[64 * 1024];
            int n;
            while ((n = in.read(b)) > 0) out.write(b, 0, n);
        } catch (IOException e) {
            cr.delete(uri, null, null);
            throw e;
        }
        ContentValues pronto = new ContentValues();
        pronto.put(MediaStore.MediaColumns.IS_PENDING, 0);
        cr.update(uri, pronto, null, null);
        return uri;
    }

    /** Guarda o vídeo salvo para o app pôr no Histórico quando for aberto. */
    private void guardarNoHistorico(Info info, Uri uri, long tamanho) {
        synchronized (RapidoService.class) { try {
            SharedPreferences p = getSharedPreferences("baixador", Context.MODE_PRIVATE);
            JSONArray l = new JSONArray(p.getString(PREF_FEITOS, "[]"));
            JSONObject o = new JSONObject();
            o.put("tipo", "mp4");
            o.put("uri", uri.toString());
            o.put("mime", "video/mp4");
            o.put("rede", "tiktok");
            o.put("id", info.id);
            o.put("autor", info.autor);
            o.put("nome", info.nome);
            o.put("desc", info.desc);
            o.put("quando", System.currentTimeMillis());
            o.put("tamanho", tamanho);
            o.put("capa", info.capa);
            o.put("avatar", info.avatar);
            l.put(o);
            p.edit().putString(PREF_FEITOS, l.toString()).commit();
        } catch (Exception ignorado) {} }
    }

    private void avisarPronto(Info info, Uri uri) {
        Intent ver = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "video/mp4")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(this, proximoId.get(), ver, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String quem = info.autor.isEmpty() ? "" : " de @" + info.autor;
        nm.notify(proximoId.getAndIncrement(), base("✓ Vídeo salvo" + quem, "Filmes › Salva Vídeo · toque para ver")
            .setContentIntent(pi).setAutoCancel(true).build());
    }

    /** Não deu para baixar aqui: avisa e deixa abrir o app normal com o link (ele tem mais recursos). */
    private void abrirNoApp(String link, String motivo) {
        Intent app = new Intent(this, MainActivity.class).setAction(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, link).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent pi = PendingIntent.getActivity(this, proximoId.get(), app, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        boolean foto = "Post de fotos".equals(motivo);
        nm.notify(proximoId.getAndIncrement(), base(foto ? "Post de fotos: toque para baixar" : "Não consegui baixar rápido",
            foto ? "Abra no Salva Vídeo para montar o vídeo com as fotos" : "Toque para abrir no Salva Vídeo")
            .setContentIntent(pi).setAutoCancel(true).build());
    }

    // ---------- Internet (como o app: navegador de computador, guardando os cookies de cada passo) ----------

    private HttpURLConnection abrir(String endereco) throws IOException {
        String atual = BaixadorPlugin.urlSegura(endereco);
        for (int i = 0; i < 10; i++) {
            URL url = new URL(atual);
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(20000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", UA);
            c.setRequestProperty("Accept-Language", "pt-BR,pt;q=0.9,en;q=0.8");
            c.setRequestProperty("Accept", "*/*");
            if (!url.getHost().endsWith("tikwm.com")) c.setRequestProperty("Referer", "https://www.tiktok.com/");
            URI uri = URI.create(url.getProtocol() + "://" + url.getHost() + "/");
            for (Map.Entry<String, List<String>> e : cookies.get(uri, new HashMap<>()).entrySet()) {
                if (!e.getValue().isEmpty()) c.setRequestProperty(e.getKey(), String.join("; ", e.getValue()));
            }
            int st = c.getResponseCode();
            cookies.put(uri, c.getHeaderFields());
            if (st >= 300 && st < 400 && c.getHeaderField("Location") != null) {
                atual = BaixadorPlugin.urlSegura(new URL(url, c.getHeaderField("Location")).toString());
                c.disconnect();
                continue;
            }
            return c;
        }
        throw new IOException("Redirecionamentos demais");
    }

    private static String ler(HttpURLConnection c) throws IOException {
        try {
            InputStream in = c.getResponseCode() >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) return "";
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] b = new byte[64 * 1024];
            int n;
            while ((n = in.read(b)) > 0) buf.write(b, 0, n);
            in.close();
            return new String(buf.toByteArray(), StandardCharsets.UTF_8);
        } finally {
            c.disconnect();
        }
    }

    private static String seguro(String s, int max) {
        String r = s.replaceAll("[^\\w.-]+", "");
        if (r.length() > max) r = r.substring(0, max);
        return r.isEmpty() ? "video" : r;
    }
}
