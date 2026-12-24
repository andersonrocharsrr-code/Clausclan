package io.github.andersonrocharsrr_code.baixar;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.RectF;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.RemoteViews;
import androidx.core.app.NotificationCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.CommandButton;
import androidx.media3.session.MediaNotification;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import com.google.common.collect.ImmutableList;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Tocador de áudio do histórico. Roda como serviço de música do Android: continua tocando com o app fechado.
 * A notificação é desenhada pelo app (pedido do Anderson): capa nítida de fundo, nome, ondas do próprio áudio que
 * enchem conforme toca (tocar num ponto das ondas pula para ali), tempo e botões −10 s, anterior, tocar/pausar,
 * próximo e +10 s. A MediaSession continua para fone Bluetooth, botão do fone e tela de bloqueio.
 */
public class TocadorService extends MediaSessionService {

    /** Ondas (alturas 0..1) de cada áudio, mandadas pela tela; chave = id do item. */
    static final Map<String, float[]> ONDAS = new ConcurrentHashMap<>();

    private static final String CANAL = "tocador";
    private static final int ID_NOTIF = 4101;
    private static final String A = "salvavideo.tocador.";
    private static final int ZONAS = 10;

    private MediaSession sessao;
    private ExoPlayer player;
    private MediaNotification.Provider.Callback aviso;
    private final Handler h = new Handler(Looper.getMainLooper());
    private String capaDe = null;
    private Bitmap capa = null;

    private final Runnable tique = new Runnable() {
        @Override
        public void run() {
            if (aviso != null && player != null && player.getMediaItemCount() > 0) aviso.onNotificationChanged(new MediaNotification(ID_NOTIF, construir()));
            if (player != null && player.isPlaying()) h.postDelayed(this, 1000);
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(CANAL, "Áudio tocando", NotificationManager.IMPORTANCE_LOW);
            c.setShowBadge(false);
            c.setSound(null, null);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(c);
        }
        player = new ExoPlayer.Builder(this)
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(), true) // pausa quando outro app toca som ou chega ligação
            .setHandleAudioBecomingNoisy(true) // pausa quando tira o fone
            .setSeekBackIncrementMs(10000)
            .setSeekForwardIncrementMs(10000)
            .build();
        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean tocando) {
                h.removeCallbacks(tique);
                if (tocando) h.postDelayed(tique, 1000);
            }
        });
        Intent abrir = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pi = PendingIntent.getActivity(this, 0, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        sessao = new MediaSession.Builder(this, player).setSessionActivity(pi).build();
        setMediaNotificationProvider(new MediaNotification.Provider() {
            @Override
            public MediaNotification createNotification(MediaSession s, ImmutableList<CommandButton> botoes,
                    MediaNotification.ActionFactory fabrica, MediaNotification.Provider.Callback cb) {
                aviso = cb;
                return new MediaNotification(ID_NOTIF, construir());
            }

            @Override
            public boolean handleCustomCommand(MediaSession s, String acao, Bundle extras) {
                return false;
            }
        });
    }

    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return sessao;
    }

    /** Botões da notificação (intents para o próprio serviço). */
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String acao = intent != null ? intent.getAction() : null;
        if (acao != null && acao.startsWith(A)) {
            fazer(acao.substring(A.length()), intent);
            return START_NOT_STICKY;
        }
        return super.onStartCommand(intent, flags, startId);
    }

    private void fazer(String acao, Intent intent) {
        if (player == null) return;
        switch (acao) {
            case "play":
                if (player.isPlaying()) player.pause();
                else {
                    if (player.getPlaybackState() == Player.STATE_ENDED) player.seekTo(0);
                    else if (player.getPlaybackState() == Player.STATE_IDLE) player.prepare();
                    player.play();
                }
                break;
            case "ant": player.seekToPrevious(); break;
            case "prox": if (player.hasNextMediaItem()) player.seekToNextMediaItem(); break;
            case "volta10": player.seekBack(); break;
            case "avanca10": player.seekForward(); break;
            case "ir": {
                long dur = player.getDuration();
                if (dur > 0) player.seekTo((long) (dur * intent.getFloatExtra("fracao", 0f)));
                break;
            }
            case "fechar":
                player.stop();
                player.clearMediaItems();
                stopSelf();
                break;
        }
        if (aviso != null && player.getMediaItemCount() > 0) aviso.onNotificationChanged(new MediaNotification(ID_NOTIF, construir()));
    }

    private PendingIntent intencao(String acao, int codigo, float fracao) {
        Intent i = new Intent(this, TocadorService.class).setAction(A + acao);
        if (acao.equals("ir")) i.putExtra("fracao", fracao);
        return PendingIntent.getService(this, codigo, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static String tempo(long ms) {
        long s = Math.max(0, ms / 1000);
        return (s / 60) + ":" + String.format(java.util.Locale.ROOT, "%02d", s % 60);
    }

    private Bitmap capaAtual() {
        MediaItem m = player.getCurrentMediaItem();
        String id = m != null ? m.mediaId : null;
        if (id != null && id.equals(capaDe)) return capa;
        capaDe = id;
        capa = null;
        MediaMetadata md = player.getMediaMetadata();
        if (md.artworkData != null) {
            try {
                BitmapFactory.Options o = new BitmapFactory.Options();
                o.inPreferredConfig = Bitmap.Config.RGB_565;
                Bitmap b = BitmapFactory.decodeByteArray(md.artworkData, 0, md.artworkData.length, o);
                if (b != null) {
                    int L = 360;
                    capa = b.getWidth() > L ? Bitmap.createScaledBitmap(b, L, Math.max(1, b.getHeight() * L / b.getWidth()), true) : b;
                }
            } catch (Exception ignored) {}
        }
        return capa;
    }

    /** Ondas: barras com a altura do som; o que já tocou fica azul bebê, com a linha branca no ponto atual. */
    private Bitmap desenharOnda(String id, float fracao, int L, int A2, int barras) {
        float[] picos = id != null ? ONDAS.get(id) : null;
        if (picos == null || picos.length == 0) {
            picos = new float[48];
            long x = id != null ? id.hashCode() : 7;
            for (int i = 0; i < picos.length; i++) {
                x = (x * 1103515245L + 12345L) & 0x7fffffffL;
                picos[i] = 0.25f + ((x >> 16) % 60) / 100f * (0.6f + 0.4f * (float) Math.abs(Math.sin(i / 4.0)));
            }
        }
        Bitmap b = Bitmap.createBitmap(L, A2, Bitmap.Config.ARGB_8888);
        Canvas c = new Canvas(b);
        Paint feito = new Paint(Paint.ANTI_ALIAS_FLAG);
        feito.setColor(0xFF93C5FD);
        Paint falta = new Paint(Paint.ANTI_ALIAS_FLAG);
        falta.setColor(0x80FFFFFF);
        float passo = (float) L / barras;
        float larg = passo * 0.58f;
        for (int i = 0; i < barras; i++) {
            float v = picos[Math.min(picos.length - 1, i * picos.length / barras)];
            float alt = Math.max(A2 * 0.14f, A2 * Math.min(1f, v));
            float x0 = i * passo + (passo - larg) / 2;
            RectF r = new RectF(x0, (A2 - alt) / 2, x0 + larg, (A2 + alt) / 2);
            c.drawRoundRect(r, larg / 2, larg / 2, (i + 0.5f) / barras <= fracao ? feito : falta);
        }
        Paint cab = new Paint(Paint.ANTI_ALIAS_FLAG);
        cab.setColor(0xFFFFFFFF);
        float cx = Math.max(2, Math.min(L - 2, fracao * L));
        c.drawRoundRect(new RectF(cx - 2.5f, 0, cx + 2.5f, A2), 3, 3, cab);
        return b;
    }

    private Notification construir() {
        MediaMetadata md = player.getMediaMetadata();
        MediaItem m = player.getCurrentMediaItem();
        String id = m != null ? m.mediaId : null;
        String titulo = md.title != null ? md.title.toString() : "Áudio";
        String autor = md.artist != null ? md.artist.toString() : "";
        long dur = player.getDuration();
        long pos = player.getCurrentPosition();
        float fracao = dur > 0 ? Math.min(1f, (float) pos / dur) : 0f;
        boolean tocando = player.isPlaying() || (player.getPlayWhenReady() && player.getPlaybackState() == Player.STATE_BUFFERING);
        Bitmap img = capaAtual();

        RemoteViews g = new RemoteViews(getPackageName(), R.layout.notif_grande);
        if (img != null) g.setImageViewBitmap(R.id.n_capa, img);
        g.setTextViewText(R.id.n_titulo, titulo);
        g.setTextViewText(R.id.n_autor, autor);
        g.setImageViewBitmap(R.id.n_onda, desenharOnda(id, fracao, 560, 72, 46));
        g.setTextViewText(R.id.n_agora, tempo(pos));
        g.setTextViewText(R.id.n_total, dur > 0 ? tempo(dur) : "");
        g.setImageViewResource(R.id.n_play, tocando ? R.drawable.notif_pausa : R.drawable.notif_play);
        g.setOnClickPendingIntent(R.id.n_play, intencao("play", 1, 0));
        g.setOnClickPendingIntent(R.id.n_ant, intencao("ant", 2, 0));
        g.setOnClickPendingIntent(R.id.n_prox, intencao("prox", 3, 0));
        g.setOnClickPendingIntent(R.id.n_volta10, intencao("volta10", 4, 0));
        g.setOnClickPendingIntent(R.id.n_avanca10, intencao("avanca10", 5, 0));
        g.setOnClickPendingIntent(R.id.n_fechar, intencao("fechar", 6, 0));
        int[] zonas = { R.id.n_z0, R.id.n_z1, R.id.n_z2, R.id.n_z3, R.id.n_z4, R.id.n_z5, R.id.n_z6, R.id.n_z7, R.id.n_z8, R.id.n_z9 };
        for (int i = 0; i < ZONAS; i++) g.setOnClickPendingIntent(zonas[i], intencao("ir", 10 + i, (i + 0.5f) / ZONAS));

        RemoteViews p = new RemoteViews(getPackageName(), R.layout.notif_pequena);
        if (img != null) p.setImageViewBitmap(R.id.n_capa, img);
        p.setTextViewText(R.id.n_titulo, titulo);
        p.setImageViewBitmap(R.id.n_onda, desenharOnda(id, fracao, 400, 28, 40));
        p.setImageViewResource(R.id.n_play, tocando ? R.drawable.notif_pausa : R.drawable.notif_play);
        p.setOnClickPendingIntent(R.id.n_play, intencao("play", 1, 0));
        p.setOnClickPendingIntent(R.id.n_prox, intencao("prox", 3, 0));

        return new NotificationCompat.Builder(this, CANAL)
            .setSmallIcon(R.drawable.notif_icone)
            .setContentTitle(titulo)
            .setContentText(autor)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(p)
            .setCustomBigContentView(g)
            .setContentIntent(sessao != null ? sessao.getSessionActivity() : null)
            .setDeleteIntent(intencao("fechar", 6, 0))
            .setOngoing(tocando)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // App tirado da lista de recentes: se não está tocando, encerra (some a notificação).
        if (player == null || !player.getPlayWhenReady() || player.getMediaItemCount() == 0) stopSelf();
    }

    @Override
    public void onDestroy() {
        h.removeCallbacks(tique);
        if (sessao != null) {
            sessao.release();
            sessao = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}
