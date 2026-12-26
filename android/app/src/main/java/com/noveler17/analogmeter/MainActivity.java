package com.noveler17.analogmeter;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(MeterCameraPlugin.class);
        super.onCreate(state);
    }
}
