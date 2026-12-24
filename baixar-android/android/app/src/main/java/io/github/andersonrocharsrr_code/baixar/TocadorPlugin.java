package io.github.andersonrocharsrr_code.baixar;

import android.content.ComponentName;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.File;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONObject;

/**
 * Ponte entre a tela (app.js) e o TocadorService. A tela manda a fila de áudios do histórico e os comandos;
 * o plugin avisa a tela (evento "estado") do que está tocando, inclusive quando o comando veio da notificação.
 */
@CapacitorPlugin(name = "Tocador")
public class TocadorPlugin extends Plugin {

    private ListenableFuture<MediaController> futuro;
    private MediaController ctl;
    private final List<Runnable> esperando = new ArrayList<>();
    private final Handler h = new Handler(Looper.getMainLooper());

    private final Runnable relogio = new Runnable() {
        @Override
        public void run() {
            avisar();
            if (ctl != null && ctl.isPlaying()) h.postDelayed(this, 500);
        }
    };

    private final Player.Listener ouvinte = new Player.Listener() {
        @Override
        public void onEvents(Player player, Player.Events events) {
            avisar();
            h.removeCallbacks(relogio);
            if (player.isPlaying()) h.postDelayed(relogio, 500);
        }
    };

    /** Roda f com o controle conectado ao serviço (conecta na primeira vez). Sempre na linha principal. */
    private void comControle(Runnable f) {
        h.post(() -> {
            if (ctl != null) { f.run(); return; }
            esperando.add(f);
            if (futuro != null) return;
            SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), TocadorService.class));
            futuro = new MediaController.Builder(getContext(), token).buildAsync();
            futuro.addListener(() -> {
                try {
                    ctl = futuro.get();
                    ctl.addListener(ouvinte);
                } catch (Exception e) {
                    futuro = null;
                }
                List<Runnable> fila = new ArrayList<>(esperando);
                esperando.clear();
                if (ctl != null) for (Runnable r : fila) r.run();
            }, ContextCompat.getMainExecutor(getContext()));
        });
    }

    private JSObject estadoAtual() {
        JSObject r = new JSObject();
        if (ctl == null || ctl.getMediaItemCount() == 0) {
            r.put("ativo", false);
            return r;
        }
        MediaItem m = ctl.getCurrentMediaItem();
        long dur = ctl.getDuration();
        r.put("ativo", true);
        r.put("tocando", ctl.isPlaying() || (ctl.getPlayWhenReady() && ctl.getPlaybackState() == Player.STATE_BUFFERING));
        r.put("id", m != null ? m.mediaId : "");
        r.put("indice", ctl.getCurrentMediaItemIndex());
        r.put("posicao", ctl.getCurrentPosition() / 1000.0);
        r.put("duracao", dur > 0 ? dur / 1000.0 : 0);
        r.put("fim", ctl.getPlaybackState() == Player.STATE_ENDED);
        return r;
    }

    private void avisar() {
        notifyListeners("estado", estadoAtual());
    }

    private static Uri endereco(String s) {
        if (s.startsWith("/")) return Uri.fromFile(new File(s));
        return Uri.parse(s);
    }

    @PluginMethod
    public void tocar(PluginCall call) {
        JSArray lista = call.getArray("lista");
        int indice = call.getInt("indice", 0);
        List<MediaItem> itens = new ArrayList<>();
        try {
            for (int i = 0; i < lista.length(); i++) {
                JSONObject o = lista.getJSONObject(i);
                MediaMetadata.Builder meta = new MediaMetadata.Builder()
                    .setTitle(o.optString("titulo", "Áudio"))
                    .setArtist(o.optString("autor", ""))
                    .setAlbumTitle("Salva Vídeo");
                String capa = o.optString("capa", "");
                if (capa.startsWith("data:")) {
                    int v = capa.indexOf(',');
                    if (v > 0) {
                        try { meta.setArtworkData(Base64.decode(capa.substring(v + 1), Base64.DEFAULT), MediaMetadata.PICTURE_TYPE_FRONT_COVER); }
                        catch (Exception ignored) {}
                    }
                } else if (capa.startsWith("http")) {
                    meta.setArtworkUri(Uri.parse(capa));
                }
                itens.add(new MediaItem.Builder()
                    .setMediaId(o.optString("id", String.valueOf(i)))
                    .setUri(endereco(o.getString("uri")))
                    .setMediaMetadata(meta.build())
                    .build());
            }
        } catch (Exception e) {
            call.reject("Lista inválida: " + e.getMessage());
            return;
        }
        if (itens.isEmpty()) { call.reject("Lista vazia"); return; }
        final int ini = Math.max(0, Math.min(indice, itens.size() - 1));
        comControle(() -> {
            ctl.setMediaItems(itens, ini, 0);
            ctl.prepare();
            ctl.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void alternar(PluginCall call) {
        comControle(() -> {
            if (ctl.isPlaying()) ctl.pause();
            else {
                if (ctl.getPlaybackState() == Player.STATE_ENDED) ctl.seekTo(0);
                else if (ctl.getPlaybackState() == Player.STATE_IDLE) ctl.prepare();
                ctl.play();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void pausar(PluginCall call) {
        comControle(() -> { ctl.pause(); call.resolve(); });
    }

    @PluginMethod
    public void proximo(PluginCall call) {
        comControle(() -> { if (ctl.hasNextMediaItem()) ctl.seekToNextMediaItem(); call.resolve(); });
    }

    @PluginMethod
    public void anterior(PluginCall call) {
        comControle(() -> { ctl.seekToPrevious(); call.resolve(); });
    }

    @PluginMethod
    public void buscar(PluginCall call) {
        double s = call.getDouble("segundos", 0.0);
        comControle(() -> { ctl.seekTo((long) (s * 1000)); call.resolve(); });
    }

    @PluginMethod
    public void parar(PluginCall call) {
        comControle(() -> { ctl.stop(); ctl.clearMediaItems(); call.resolve(); });
    }

    @PluginMethod
    public void estado(PluginCall call) {
        comControle(() -> call.resolve(estadoAtual()));
    }

    @Override
    protected void handleOnDestroy() {
        h.removeCallbacks(relogio);
        if (futuro != null) MediaController.releaseFuture(futuro);
        futuro = null;
        ctl = null;
    }
}
