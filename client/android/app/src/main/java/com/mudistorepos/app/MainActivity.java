package com.mudistorepos.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SerialPrinterPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
