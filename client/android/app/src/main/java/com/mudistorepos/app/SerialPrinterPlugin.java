package com.mudistorepos.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Context;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Receipt printers with the old serial Bluetooth (SPP). The phone pairs with them in its own settings; this only sends the bytes. */
@SuppressLint("MissingPermission") // asked for in allowed()
@CapacitorPlugin(name = "SerialPrinter", permissions = @Permission(alias = "bluetooth", strings = { Manifest.permission.BLUETOOTH_CONNECT }))
public class SerialPrinterPlugin extends Plugin {

    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private static final int PART = 1024;

    private final ExecutorService line = Executors.newSingleThreadExecutor(); // one receipt after the other
    private BluetoothSocket socket;
    private String address;

    private boolean allowed(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || getPermissionState("bluetooth") == PermissionState.GRANTED) return true;
        requestPermissionForAlias("bluetooth", call, "answered");
        return false;
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        if (getPermissionState("bluetooth") != PermissionState.GRANTED) call.reject("Bluetooth is not allowed", "DENIED");
        else if (call.getMethodName().equals("paired")) paired(call);
        else write(call);
    }

    private BluetoothAdapter adapter() {
        return ((BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE)).getAdapter();
    }

    @PluginMethod
    public void paired(PluginCall call) {
        if (!allowed(call)) return;
        JSArray devices = new JSArray();
        BluetoothAdapter adapter = adapter();
        if (adapter != null) for (BluetoothDevice d : adapter.getBondedDevices()) {
            if (d.getType() == BluetoothDevice.DEVICE_TYPE_LE) continue;
            devices.put(new JSObject().put("address", d.getAddress()).put("name", d.getName() == null ? d.getAddress() : d.getName()));
        }
        call.resolve(new JSObject().put("devices", devices));
    }

    @PluginMethod
    public void write(PluginCall call) {
        if (!allowed(call)) return;
        line.execute(() -> {
            try {
                byte[] data = Base64.decode(call.getString("data", ""), Base64.DEFAULT);
                String to = call.getString("address", "");
                boolean fresh = connect(to);
                try {
                    send(data);
                } catch (IOException e) {
                    // The printer was switched off since the last receipt. Nothing of this one was taken yet, so once more is safe.
                    if (fresh || sent > 0) throw e;
                    drop();
                    connect(to);
                    send(data);
                }
                call.resolve();
            } catch (Exception e) {
                drop();
                call.reject(e.getMessage() == null ? "No connection" : e.getMessage());
            }
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        line.execute(() -> {
            drop();
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        line.execute(this::drop);
        line.shutdown();
    }

    private int sent;

    /** Small parts with a pause: cheap printers have little memory and lose lines when a picture comes at once. */
    private void send(byte[] data) throws IOException {
        sent = 0;
        OutputStream out = socket.getOutputStream();
        while (sent < data.length) {
            int n = Math.min(PART, data.length - sent);
            out.write(data, sent, n);
            out.flush();
            sent += n;
            try {
                Thread.sleep(20);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IOException("Stopped");
            }
        }
    }

    /** @return true when a new connection was made */
    private boolean connect(String to) throws IOException {
        if (socket != null && socket.isConnected() && to.equals(address)) return false;
        drop();
        BluetoothAdapter adapter = adapter();
        if (adapter == null || !adapter.isEnabled()) throw new IOException("Bluetooth is off");
        BluetoothDevice device = adapter.getRemoteDevice(to);
        try {
            socket = device.createRfcommSocketToServiceRecord(SPP);
            socket.connect();
        } catch (IOException e) {
            drop();
            socket = device.createInsecureRfcommSocketToServiceRecord(SPP); // some printers refuse the first way
            socket.connect();
        }
        address = to;
        return true;
    }

    private void drop() {
        try {
            if (socket != null) socket.close();
        } catch (IOException ignored) {
            // it is gone either way
        }
        socket = null;
        address = null;
    }
}
