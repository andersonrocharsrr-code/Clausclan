package io.github.andersonrocharsrr_code.baixar;

import android.app.PendingIntent;
import android.content.Intent;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;

/**
 * Tocador de áudio do histórico. Roda como serviço de música do Android: continua tocando com o app fechado
 * e aparece no tocador do próprio celular (notificação e tela de bloqueio), igual ao Spotify: capa de fundo,
 * nome, linha do tempo em onda que dá para arrastar, voltar, pausar e próximo. O Media3 monta tudo a partir da
 * MediaSession; no Samsung fica no estilo do One UI (pedido do Anderson, com vídeo do Spotify de exemplo).
 */
public class TocadorService extends MediaSessionService {

    private MediaSession sessao;

    @Override
    public void onCreate() {
        super.onCreate();
        ExoPlayer player = new ExoPlayer.Builder(this)
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(), true) // pausa quando outro app toca som ou chega ligação
            .setHandleAudioBecomingNoisy(true) // pausa quando tira o fone
            .build();
        Intent abrir = getPackageManager().getLaunchIntentForPackage(getPackageName());
        PendingIntent pi = PendingIntent.getActivity(this, 0, abrir,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        sessao = new MediaSession.Builder(this, player).setSessionActivity(pi).build();
    }

    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return sessao;
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // App tirado da lista de recentes: se não está tocando, encerra (some a notificação).
        Player p = sessao != null ? sessao.getPlayer() : null;
        if (p == null || !p.getPlayWhenReady() || p.getMediaItemCount() == 0) stopSelf();
    }

    @Override
    public void onDestroy() {
        if (sessao != null) {
            sessao.getPlayer().release();
            sessao.release();
            sessao = null;
        }
        super.onDestroy();
    }
}
