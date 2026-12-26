package com.noveler17.analogmeter;

import android.Manifest;
import android.graphics.Bitmap;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.TotalCaptureResult;
import android.util.Base64;
import android.util.Size;
import androidx.camera.camera2.interop.Camera2Interop;
import androidx.camera.camera2.interop.ExperimentalCamera2Interop;
import androidx.camera.core.CameraInfo;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.util.LinkedHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "MeterCamera", permissions = {
    @Permission(alias = "camera", strings = {Manifest.permission.CAMERA})
})
@ExperimentalCamera2Interop
public class MeterCameraPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile Stream stream;
    private ProcessCameraProvider provider;
    private ImageAnalysis analysis;

    @PluginMethod public void start(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            close();
            stream = new Stream(call.getString("session"));
            if (getPermissionState("camera") == PermissionState.GRANTED) granted(call);
            else requestPermissionForAlias("camera", call, "granted");
        });
    }

    @PermissionCallback private void granted(PluginCall call) {
        Stream target = stream;
        if (target == null || !target.id.equals(call.getString("session"))) {
            call.reject("Stopped");
            return;
        }
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            close();
            call.reject("Camera access denied", "DENIED");
            return;
        }
        var future = ProcessCameraProvider.getInstance(getContext());
        future.addListener(() -> {
            if (target != stream) {
                call.reject("Stopped");
                return;
            }
            try {
                provider = future.get();
                ImageAnalysis.Builder builder = new ImageAnalysis.Builder()
                    .setTargetResolution(new Size(640, 480))
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST);
                new Camera2Interop.Extender<>(builder).setSessionCaptureCallback(target);
                analysis = builder.build();
                CameraInfo camera = provider.bindToLifecycle(getActivity(),
                    CameraSelector.DEFAULT_BACK_CAMERA, analysis).getCameraInfo();
                analysis.setAnalyzer(worker, image -> {
                    try {
                        if (target != stream) return;
                        int display = getActivity().getWindowManager().getDefaultDisplay().getRotation();
                        target.accept(image, camera.getSensorRotationDegrees(display));
                    } finally {
                        image.close();
                    }
                });
                call.resolve();
            } catch (Exception error) {
                close();
                call.reject("Rear camera unavailable", error);
            }
        }, ContextCompat.getMainExecutor(getContext()));
    }

    @PluginMethod public void read(PluginCall call) {
        Stream target = stream;
        if (target == null || !target.id.equals(call.getString("session"))) call.reject("Stopped");
        else call.resolve(target.take());
    }

    @PluginMethod public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (stream != null && stream.id.equals(call.getString("session"))) close();
            call.resolve();
        });
    }

    private void close() {
        stream = null;
        if (analysis != null) {
            analysis.clearAnalyzer();
            provider.unbind(analysis);
            analysis = null;
        }
    }

    @Override protected void handleOnStop() { close(); }
    @Override protected void handleOnDestroy() {
        close();
        worker.shutdown();
    }

    // Camera2 results and analysis images can arrive in either order.
    // Only pair identical sensor timestamps, never the most recent ISO.
    private static final class Stream extends CameraCaptureSession.CaptureCallback {
        final String id;
        final LinkedHashMap<Long, TotalCaptureResult> results = new LinkedHashMap<>();
        long timestamp = -1;
        JSObject preview;
        Stream(String id) { this.id = id; }

        @Override public synchronized void onCaptureCompleted(CameraCaptureSession session,
                CaptureRequest request, TotalCaptureResult result) {
            Long time = result.get(CaptureResult.SENSOR_TIMESTAMP);
            if (time == null) return;
            results.put(time, result);
            if (results.size() > 12) results.remove(results.keySet().iterator().next());
        }

        void accept(ImageProxy image, int rotation) {
            long time = image.getImageInfo().getTimestamp();
            if (timestamp >= 0 && time - timestamp < 66_000_000L) return;
            Bitmap bitmap = image.toBitmap();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            bitmap.compress(Bitmap.CompressFormat.JPEG, 85, bytes);
            bitmap.recycle();
            JSObject next = new JSObject();
            next.put("jpeg", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP));
            next.put("rotation", rotation);
            synchronized (this) {
                timestamp = time;
                preview = next;
            }
        }

        synchronized JSObject take() {
            if (preview == null) return new JSObject();
            JSObject frame = preview;
            preview = null;
            TotalCaptureResult result = results.remove(timestamp);
            if (result != null) {
                Integer iso = result.get(CaptureResult.SENSOR_SENSITIVITY);
                Long ns = result.get(CaptureResult.SENSOR_EXPOSURE_TIME);
                Float aperture = result.get(CaptureResult.LENS_APERTURE);
                if (iso != null) frame.put("iso", iso.intValue());
                if (ns != null) frame.put("seconds", ns / 1_000_000_000.0);
                if (aperture != null) frame.put("fNumber", aperture.doubleValue());
            }
            return frame;
        }
    }
}
