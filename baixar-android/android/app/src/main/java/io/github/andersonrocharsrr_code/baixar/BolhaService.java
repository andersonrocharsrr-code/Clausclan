package io.github.andersonrocharsrr_code.baixar;

import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Process;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;

import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Ícone flutuante do "Download rápido". Aparece SÓ com o TikTok na tela (o app olha qual app está na frente pelo
 * "Acesso ao uso" do Android) e some nos outros apps e enquanto o próprio Salva Vídeo está aberto.
 * - Começa como uma bolinha pequena na borda; tocando nela, cresce para o botão de download com um X pequeno.
 * - Botão: abre o Salva Vídeo com a aba de opções (Full HD, MP3, fotos) do link copiado.
 * - X: fecha o ícone até sair do TikTok (na próxima vez que abrir o TikTok, a bolinha volta).
 * - Sem tocar, o botão grande volta a ser bolinha depois de alguns segundos. Dá para arrastar; gruda na borda.
 * (O Android 10+ não deixa ler o que foi copiado com o app em segundo plano: o link é lido quando o app abre pelo toque.)
 */
public class BolhaService extends Service {

    private static final String CANAL = "baixar_bolha";
    private static final int ID = 7102;
    static final String PARAR = "parar";
    private static final Set<String> TIKTOK = new HashSet<>(Arrays.asList(
        "com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.zhiliaoapp.musically.go", "com.ss.android.ugc.aweme"));
    static BolhaService instancia;
    private static volatile boolean appNaTela = false;

    private final Handler h = new Handler(Looper.getMainLooper());
    private WindowManager wm;
    private FrameLayout janela;      // a janela flutuante (tamanho muda: bolinha ou botão)
    private View bolinha, botao, xis;
    private WindowManager.LayoutParams lp;
    private boolean grande = false;
    private boolean fechado = false; // apertou o X: fica escondido até sair do TikTok
    private boolean tiktokNaFrente = false;
    private String ultimoApp = "";
    private long ultimaConsulta = 0;

    static boolean podeSobrepor(Context c) {
        return Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c);
    }

    /** "Acesso ao uso": sem ele o app não sabe se o TikTok está na tela. */
    static boolean temAcessoUso(Context c) {
        try {
            AppOpsManager ao = (AppOpsManager) c.getSystemService(Context.APP_OPS_SERVICE);
            int m = Build.VERSION.SDK_INT >= 29
                ? ao.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName())
                : ao.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.getPackageName());
            return m == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    /** O app avisa quando aparece (o ícone some) e quando sai da tela. */
    static void appVisivel(boolean sim) {
        appNaTela = sim;
        BolhaService s = instancia;
        if (s != null) s.h.post(s::atualizar);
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
            c.setDescription("Mantém o ícone de download ligado no TikTok");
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
            .setContentText("No TikTok: copie o link e toque na bolinha")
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
        if (janela == null) {
            criarJanela();
            h.post(vigia);
        }
        return START_STICKY;
    }

    private void parar() {
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    // ---------- Qual app está na tela (a cada 0,7 s) ----------

    private final Runnable vigia = new Runnable() {
        @Override
        public void run() {
            verApp();
            atualizar();
            h.postDelayed(this, 700);
        }
    };

    private void verApp() {
        if (!temAcessoUso(this)) { tiktokNaFrente = false; return; }
        try {
            UsageStatsManager um = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
            long agora = System.currentTimeMillis();
            long desde = ultimaConsulta == 0 ? agora - 60 * 60 * 1000 : ultimaConsulta - 2000;
            ultimaConsulta = agora;
            UsageEvents ev = um.queryEvents(desde, agora);
            UsageEvents.Event e = new UsageEvents.Event();
            String novo = null;
            while (ev.hasNextEvent()) {
                ev.getNextEvent(e);
                if (e.getEventType() == UsageEvents.Event.MOVE_TO_FOREGROUND) novo = e.getPackageName();
            }
            if (novo == null || novo.equals(ultimoApp)) return;
            ultimoApp = novo;
            if (novo.equals(getPackageName())) return; // o próprio Salva Vídeo: não muda nada
            boolean tt = TIKTOK.contains(novo);
            // Saiu do TikTok para outro app: na volta, a bolinha aparece de novo (mesmo se tinha fechado no X).
            if (!tt && !ehDoSistema(novo)) { fechado = false; tiktokNaFrente = false; }
            else if (tt) tiktokNaFrente = true;
        } catch (Exception ignorado) {}
    }

    // Telas do sistema por cima do TikTok (aviso, teclado, folha de compartilhar): o TikTok continua "na frente".
    private static boolean ehDoSistema(String p) {
        return p.equals("android") || p.startsWith("com.android.systemui") || p.contains("inputmethod")
            || p.contains("intentresolver") || p.equals("com.android.permissioncontroller") || p.contains("honeyboard");
    }

    private void atualizar() {
        if (janela == null) return;
        boolean mostrar = tiktokNaFrente && !appNaTela && !fechado;
        if (!mostrar && grande) mudarTamanho(false);
        janela.setVisibility(mostrar ? View.VISIBLE : View.GONE);
    }

    // ---------- A janela flutuante ----------

    private int dp(float v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private static GradientDrawable circulo(int a, int b) {
        GradientDrawable g = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[] { a, b });
        g.setShape(GradientDrawable.OVAL);
        return g;
    }

    private final int TAM_MINI = 30, TAM_BOTAO = 56, TAM_X = 22, MARGEM_X = 8;

    private void criarJanela() {
        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        janela = new FrameLayout(this);
        janela.setClipChildren(false);

        // Bolinha pequena (minimizado).
        FrameLayout mini = new FrameLayout(this);
        GradientDrawable fm = circulo(0xFFFF4D73, 0xFFE11D48);
        fm.setStroke(dp(2), 0x88FFFFFF);
        mini.setBackground(fm);
        mini.setAlpha(0.85f);
        ImageView icm = new ImageView(this);
        icm.setImageResource(R.drawable.ic_notif_baixar);
        mini.addView(icm, new FrameLayout.LayoutParams(dp(TAM_MINI - 12), dp(TAM_MINI - 12), Gravity.CENTER));
        bolinha = mini;

        // Botão grande de download.
        FrameLayout bt = new FrameLayout(this);
        GradientDrawable fb = circulo(0xFFFF4D73, 0xFFE11D48);
        fb.setStroke(dp(3), 0x55FFFFFF);
        bt.setBackground(fb);
        bt.setElevation(dp(6));
        ImageView icb = new ImageView(this);
        icb.setImageResource(R.drawable.ic_notif_baixar);
        bt.addView(icb, new FrameLayout.LayoutParams(dp(TAM_BOTAO - 26), dp(TAM_BOTAO - 26), Gravity.CENTER));
        bt.setContentDescription("Baixar o link copiado");
        botao = bt;

        // X pequeno no canto do botão.
        TextView x = new TextView(this);
        x.setText("✕");
        x.setTextColor(0xFFFFFFFF);
        // Só o X, sem círculo em volta; a sombra deixa ele visível em cima de vídeo claro.
        x.setTextSize(15);
        x.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        x.setGravity(Gravity.CENTER);
        x.setShadowLayer(dp(3), 0, 0, 0xCC000000);
        x.setContentDescription("Fechar");
        x.setOnClickListener(v -> { fechado = true; atualizar(); });
        xis = x;

        janela.addView(bolinha);
        janela.addView(botao);
        janela.addView(xis);

        int tipo = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE;
        lp = new WindowManager.LayoutParams(dp(TAM_MINI), dp(TAM_MINI), tipo,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT);
        lp.gravity = Gravity.TOP | Gravity.START;
        SharedPreferences p = getSharedPreferences("baixador", MODE_PRIVATE);
        DisplayMetrics dm = getResources().getDisplayMetrics();
        lp.x = p.getInt("bolhaX2", dm.widthPixels - dp(TAM_MINI) - dp(4));
        lp.y = p.getInt("bolhaY2", dm.heightPixels / 3);

        View.OnTouchListener arrastar = new View.OnTouchListener() {
            float x0, y0; int px, py; boolean arrastou;
            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        x0 = e.getRawX(); y0 = e.getRawY(); px = lp.x; py = lp.y; arrastou = false;
                        h.removeCallbacks(encolher);
                        v.animate().scaleX(0.9f).scaleY(0.9f).setDuration(90).start();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = e.getRawX() - x0, dy = e.getRawY() - y0;
                        if (!arrastou && Math.hypot(dx, dy) > dp(8)) arrastou = true;
                        if (arrastou) {
                            lp.x = px + Math.round(dx);
                            lp.y = Math.max(0, py + Math.round(dy));
                            wm.updateViewLayout(janela, lp);
                        }
                        return true;
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL:
                        v.animate().scaleX(1f).scaleY(1f).setDuration(120).start();
                        if (arrastou) grudarNaBorda();
                        else if (e.getActionMasked() == MotionEvent.ACTION_UP) {
                            if (v == bolinha) mudarTamanho(true);
                            else abrirApp();
                        }
                        if (grande) h.postDelayed(encolher, 5000);
                        return true;
                }
                return false;
            }
        };
        bolinha.setOnTouchListener(arrastar);
        botao.setOnTouchListener(arrastar);

        mudarTamanho(false);
        janela.setVisibility(View.GONE);
        wm.addView(janela, lp);
    }

    private final Runnable encolher = () -> mudarTamanho(false);

    /** Bolinha pequena ↔ botão grande com o X. Mantém o centro no mesmo lugar e a janela dentro da tela. */
    private void mudarTamanho(boolean paraGrande) {
        if (janela == null) return;
        int antes = lp.width;
        grande = paraGrande;
        int larg = getResources().getDisplayMetrics().widthPixels;
        int tamBt = dp(TAM_BOTAO), tamX = dp(TAM_X), folga = dp(MARGEM_X);
        if (paraGrande) {
            int lado = tamBt + folga;          // espaço para o X sair um pouco do botão
            boolean naDireita = lp.x + antes / 2 > larg / 2;
            bolinha.setVisibility(View.GONE);
            botao.setVisibility(View.VISIBLE);
            xis.setVisibility(View.VISIBLE);
            // Botão embaixo, do lado da borda; o X no canto de cima, do lado de dentro da tela.
            botao.setLayoutParams(new FrameLayout.LayoutParams(tamBt, tamBt, Gravity.BOTTOM | (naDireita ? Gravity.END : Gravity.START)));
            xis.setLayoutParams(new FrameLayout.LayoutParams(tamX, tamX, Gravity.TOP | (naDireita ? Gravity.START : Gravity.END)));
            lp.width = lado; lp.height = lado;
            lp.x = naDireita ? larg - lado - dp(4) : dp(4);
            lp.y = Math.max(0, lp.y - (lado - antes) / 2);
            botao.setScaleX(0.4f); botao.setScaleY(0.4f);
            botao.animate().scaleX(1f).scaleY(1f).setDuration(160).start();
            h.removeCallbacks(encolher);
            h.postDelayed(encolher, 5000);
        } else {
            int mini = dp(TAM_MINI);
            boolean naDireita = lp.x + antes / 2 > larg / 2;
            h.removeCallbacks(encolher);
            botao.setVisibility(View.GONE);
            xis.setVisibility(View.GONE);
            bolinha.setVisibility(View.VISIBLE);
            bolinha.setLayoutParams(new FrameLayout.LayoutParams(mini, mini, Gravity.CENTER));
            lp.y = Math.max(0, lp.y + (antes - mini) / 2);
            lp.width = mini; lp.height = mini;
            lp.x = naDireita ? larg - mini - dp(4) : dp(4);
        }
        try { if (janela.isAttachedToWindow()) wm.updateViewLayout(janela, lp); } catch (Exception ignorado) {}
    }

    private void grudarNaBorda() {
        int larg = getResources().getDisplayMetrics().widthPixels;
        int alvo = lp.x + lp.width / 2 < larg / 2 ? dp(4) : larg - lp.width - dp(4);
        if (grande) mudarTamanho(true); // reposiciona botão e X para o lado certo
        android.animation.ValueAnimator a = android.animation.ValueAnimator.ofInt(lp.x, alvo);
        a.setDuration(180);
        a.addUpdateListener(an -> {
            lp.x = (int) an.getAnimatedValue();
            try { wm.updateViewLayout(janela, lp); } catch (Exception ignorado) {}
        });
        a.start();
        int mini = dp(TAM_MINI);
        int yMini = grande ? lp.y + (lp.height - mini) / 2 : lp.y;
        getSharedPreferences("baixador", MODE_PRIVATE).edit()
            .putInt("bolhaX2", alvo < larg / 2 ? dp(4) : larg - mini - dp(4)).putInt("bolhaY2", yMini).apply();
    }

    private void abrirApp() {
        mudarTamanho(false);
        Intent i = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_MAIN)
            .putExtra("bolha", true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        startActivity(i);
    }

    @Override
    public void onDestroy() {
        h.removeCallbacksAndMessages(null);
        if (janela != null) { try { wm.removeView(janela); } catch (Exception ignorado) {} janela = null; }
        if (instancia == this) instancia = null;
        super.onDestroy();
    }
}
