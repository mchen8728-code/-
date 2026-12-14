package com.jingjing.readingroom;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(RoomUpdater.class);
        super.onCreate(state);
    }
}
