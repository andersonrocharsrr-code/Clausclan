package io.github.andersonrocharsrr_code.baixar;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.widget.Toast;

/**
 * Entrada do Salva Vídeo no Compartilhar. Com a chave "Download rápido" do menu desligada, só abre o app com o link
 * (como sempre foi). Ligada, não abre o app. Passa o link para o RapidoService (que baixa em segundo plano,
 * com o progresso na notificação) e fecha na hora, deixando a pessoa no TikTok.
 * Link que não é do TikTok (Instagram…) abre o app normal, que já sabe lidar com ele.
 */
public class RapidoActivity extends Activity {

    static final String PREF_LIGADO = "rapidoLigado";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        CharSequence t = in == null ? null : in.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String texto = t == null ? "" : t.toString();
        boolean ligado = getSharedPreferences("baixador", MODE_PRIVATE).getBoolean(PREF_LIGADO, false);
        String link = ligado ? RapidoService.linkDoTikTok(texto) : null;
        if (link == null) {
            Intent app = new Intent(this, MainActivity.class);
            app.setAction(Intent.ACTION_SEND);
            app.setType("text/plain");
            app.putExtra(Intent.EXTRA_TEXT, texto);
            app.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(app);
            finish();
            return;
        }
        Intent s = new Intent(this, RapidoService.class).putExtra("link", link);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(s); else startService(s);
        Toast.makeText(this, "Baixando no Salva Vídeo…", Toast.LENGTH_SHORT).show();
        // Android 13+: sem esta permissão o progresso não aparece na barra de notificações (o download continua).
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            && !getSharedPreferences("baixador", MODE_PRIVATE).getBoolean("pediuNotif", false)) {
            getSharedPreferences("baixador", MODE_PRIVATE).edit().putBoolean("pediuNotif", true).apply();
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1);
            return;
        }
        finish();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        finish();
    }
}
