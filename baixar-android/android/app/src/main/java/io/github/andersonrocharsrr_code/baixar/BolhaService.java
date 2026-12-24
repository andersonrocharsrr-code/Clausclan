package io.github.andersonrocharsrr_code.baixar;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

/**
 * Ícone flutuante do "Download rápido": fica por cima dos outros apps (TikTok) enquanto a chave do menu estiver ligada.
 * A pessoa copia o link no TikTok e toca no ícone: o Salva Vídeo abre com a aba pequena de opções (Full HD, MP3, fotos)
 * e, depois de baixar, volta sozinho para o TikTok. (O Android 10+ não deixa um app ler o que foi copiado enquanto está
 * em segundo plano; por isso o link é lido quando o app abre pelo toque, e o ícone fica sempre visível.)
 * Arrasta para qualquer lugar; solta e ele gruda na borda mais perto. Some enquanto o próprio app está na tela.
 */
public class BolhaService extends Service {

    private static final String CANAL = "baixar_bolha";
    private static final int ID = 7102;
    static final String PARAR = "parar";
    static BolhaService instancia;

    private WindowManager wm;
    private View bolha;
    private WindowManager.LayoutParams lp;
    private static volatile boolean appNaTela = false;

    static boolean podeSobrepor(Context c) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
    }

    /** O app avisa quando aparece (o ícone some) e quando sai da tela (o ícone volta). */
    static void appVisivel(boolean sim) {
        appNaTela = sim;
        BolhaService s = instancia;
        if (s != null && s.bolha != null) s.bolha.setVisibility(sim ? View.GONE : View.VISIBLE);
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        instancia = this;
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CANAL) == null) {
            NotificationChannel c = new NotificationChannel(CANAL, "Ícone do Download rápido", NotificationManager.IMPORTANCE_MIN);
            c.setDescription("Mantém o ícone flutuante de download ligado");
            nm.createNotificationChannel(c);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && PARAR.equals(intent.getAction())) {
            getSharedPreferences("baixador", MODE_PRIVATE).edit().putBoolean(RapidoActivity.PREF_LIGADO, false).apply();
            parar();
            return START_NOT_STICKY;
        }
        Intent desligar = new Intent(this, BolhaService.class).setAction(PARAR);
        PendingIntent piDesligar = PendingIntent.getService(this, 1, desligar, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Notification n = new NotificationCompat.Builder(this, CANAL)
            .setSmallIcon(R.drawable.ic_notif_baixar)
            .setContentTitle("Download rápido ligado")
            .setContentText("Copie o link no TikTok e toque no ícone flutuante")
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .addAction(0, "Desligar", piDesligar)
            .build();
        if (Build.VERSION.SDK_INT >= 34) {
            ServiceCompat.startForeground(this, ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(ID, n);
        }
        if (!podeSobrepor(this)) { parar(); return START_NOT_STICKY; }
        if (bolha == null) criarBolha();
        return START_STICKY;
    }

    private void parar() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private void criarBolha() {
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        int tam = dp(58);
        FrameLayout caixa = new FrameLayout(this);
        GradientDrawable fundo = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[] { 0xFFFF4D73, 0xFFE11D48 });
        fundo.setShape(GradientDrawable.OVAL);
        fundo.setStroke(dp(3), 0x55FFFFFF);
        caixa.setBackground(fundo);
        caixa.setElevation(dp(6));
        caixa.setAlpha(0.95f);
        ImageView ic = new ImageView(this);
        ic.setImageResource(R.drawable.ic_notif_baixar);
        int m = dp(14);
        FrameLayout.LayoutParams flp = new FrameLayout.LayoutParams(tam - 2 * m, tam - 2 * m, Gravity.CENTER);
        caixa.addView(ic, flp);
        caixa.setContentDescription("Baixar o link copiado");

        int tipo = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        lp = new WindowManager.LayoutParams(tam, tam, tipo,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        SharedPreferences p = getSharedPreferences("baixador", MODE_PRIVATE);
        DisplayMetrics dm = getResources().getDisplayMetrics();
        lp.x = p.getInt("bolhaX", dm.widthPixels - tam - dp(6));
        lp.y = p.getInt("bolhaY", dm.heightPixels / 3);

        caixa.setOnTouchListener(new View.OnTouchListener() {
            float x0, y0; int px, py; boolean arrastou;
            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        x0 = e.getRawX(); y0 = e.getRawY(); px = lp.x; py = lp.y; arrastou = false;
                        v.animate().scaleX(0.9f).scaleY(0.9f).setDuration(90).start();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = e.getRawX() - x0, dy = e.getRawY() - y0;
                        if (!arrastou && Math.hypot(dx, dy) > dp(8)) arrastou = true;
                        if (arrastou) {
                            lp.x = px + Math.round(dx);
                            lp.y = Math.max(0, py + Math.round(dy));
                            wm.updateViewLayout(caixa, lp);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        v.animate().scaleX(1f).scaleY(1f).setDuration(120).start();
                        if (arrastou) grudarNaBorda(caixa, tam);
                        else if (e.getActionMasked() == MotionEvent.ACTION_UP) abrirApp();
                        return true;
                }
                return false;
            }
        });
        bolha = caixa;
        bolha.setVisibility(appNaTela ? View.GONE : View.VISIBLE);
        wm.addView(bolha, lp);
    }

    private void grudarNaBorda(View v, int tam) {
        int larg = getResources().getDisplayMetrics().widthPixels;
        int alvo = lp.x + tam / 2 < larg / 2 ? dp(6) : larg - tam - dp(6);
        int de = lp.x;
        android.animation.ValueAnimator a = android.animation.ValueAnimator.ofInt(de, alvo);
        a.setDuration(180);
        a.addUpdateListener(an -> {
            lp.x = (int) an.getAnimatedValue();
            try { wm.updateViewLayout(v, lp); } catch (Exception ignorado) {}
        });
        a.start();
        getSharedPreferences("baixador", MODE_PRIVATE).edit().putInt("bolhaX", alvo).putInt("bolhaY", lp.y).apply();
    }

    private void abrirApp() {
        Intent i = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .putExtra("bolha", true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        startActivity(i);
    }

    @Override
    public void onDestroy() {
        if (bolha != null) { try { wm.removeView(bolha); } catch (Exception ignorado) {} bolha = null; }
        if (instancia == this) instancia = null;
        super.onDestroy();
    }
}
