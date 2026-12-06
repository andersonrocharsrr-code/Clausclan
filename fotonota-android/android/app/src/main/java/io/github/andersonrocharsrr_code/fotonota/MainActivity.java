package io.github.andersonrocharsrr_code.fotonota;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(RecebidoPlugin.class);
        super.onCreate(savedInstanceState);
        RecebidoPlugin.guardar(this, getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        RecebidoPlugin.guardar(this, intent);
        RecebidoPlugin.avisar(getBridge());
    }
}
