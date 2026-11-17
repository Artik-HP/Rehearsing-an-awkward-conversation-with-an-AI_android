package com.artik.rehearsal;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import android.media.MediaRecorder;
import android.os.SystemClock;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.getcapacitor.annotation.ActivityCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;
import android.os.Build;
import android.os.Bundle;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(name = "RehearsalNative", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class RehearsalNativePlugin extends Plugin {
    private static final String ALIAS = "rehearsal-openrouter-v1";
    private final ExecutorService network = Executors.newFixedThreadPool(2);
    private static final class NetworkRequest {
        volatile boolean cancelled;
        volatile HttpURLConnection connection;
        void cancel() {
            cancelled = true;
            HttpURLConnection current = connection;
            if (current != null) current.disconnect();
        }
    }
    private final Map<String, NetworkRequest> networkRequests = new ConcurrentHashMap<>();
    private MediaRecorder recorder;
    private File recordingFile;
    private long recordingStarted;
    private JSObject stoppedRecording;
    // Голосовой диалог: синтез и распознавание выполняются только на устройстве.
    private TextToSpeech tts;
    private boolean ttsReady;
    private boolean ttsLocalVoice;
    private final Map<String, PluginCall> speaking = new ConcurrentHashMap<>();
    private SpeechRecognizer recognizer;
    private PluginCall recognizeCall;
    private final android.os.Handler mainHandler = new android.os.Handler(android.os.Looper.getMainLooper());

    private boolean onDeviceRecognition() {
        return Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    @PluginMethod
    public void speechStatus(PluginCall call) {
        ensureTts(() -> {
            JSObject result = new JSObject();
            result.put("onDeviceRecognition", onDeviceRecognition());
            result.put("tts", ttsReady && ttsLocalVoice);
            call.resolve(result);
        });
    }

    private void ensureTts(Runnable then) {
        if (tts != null) { then.run(); return; }
        tts = new TextToSpeech(getContext(), status -> {
            ttsReady = status == TextToSpeech.SUCCESS;
            if (ttsReady) {
                Voice local = null;
                try {
                    for (Voice voice : tts.getVoices()) {
                        // Только голоса, не требующие сети: текст реплик не уходит в облако.
                        if ("ru".equals(voice.getLocale().getLanguage()) && !voice.isNetworkConnectionRequired()) { local = voice; break; }
                    }
                } catch (Exception ignored) {}
                ttsLocalVoice = local != null;
                if (local != null) tts.setVoice(local);
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) {}
                    @Override public void onDone(String id) { PluginCall c = speaking.remove(id); if (c != null) c.resolve(); }
                    @Override public void onError(String id) { PluginCall c = speaking.remove(id); if (c != null) c.reject("Не удалось озвучить реплику."); }
                    @Override public void onStop(String id, boolean interrupted) { PluginCall c = speaking.remove(id); if (c != null) c.resolve(); }
                });
            }
            then.run();
        });
    }

    @PluginMethod
    public void speak(PluginCall call) {
        final String text = call.getString("text", "");
        final float rate = call.getFloat("rate", 1.0f);
        if (text.isEmpty() || text.length() > 2000) { call.reject("Недопустимый текст для озвучивания."); return; }
        ensureTts(() -> {
            if (!ttsReady || !ttsLocalVoice) { call.reject("На устройстве нет локального русского голоса. Установите его в настройках синтеза речи."); return; }
            tts.setSpeechRate(Math.max(0.6f, Math.min(1.6f, rate)));
            String id = "utt-" + SystemClock.elapsedRealtime();
            speaking.put(id, call);
            Bundle params = new Bundle();
            if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, id) != TextToSpeech.SUCCESS) { speaking.remove(id); call.reject("Не удалось озвучить реплику."); }
        });
    }

    @PluginMethod
    public void stopSpeaking(PluginCall call) {
        if (tts != null) tts.stop();
        for (PluginCall pending : speaking.values()) pending.resolve();
        speaking.clear();
        call.resolve();
    }

    @PluginMethod
    public void recognize(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) { requestPermissionForAlias("microphone", call, "recognizePermission"); return; }
        startRecognition(call);
    }

    @PermissionCallback
    private void recognizePermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) startRecognition(call);
        else call.reject("Доступ к микрофону запрещён. Разрешите его в настройках Samsung → Приложения → Репетиция → Разрешения.");
    }

    private void startRecognition(PluginCall call) {
        if (!onDeviceRecognition()) { call.reject("Локальное распознавание речи недоступно на этом устройстве. Облачное распознавание не используется — ответьте текстом."); return; }
        if (recorder != null) { call.reject("Сначала остановите голосовую запись."); return; }
        getActivity().runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) { call.reject("Локальное распознавание требует Android 12 или новее."); return; }
            releaseRecognizer("Распознавание перезапущено.");
            // Каждый сеанс хранит СВОЙ распознаватель и СВОЙ вызов: запоздалые события
            // уничтоженного сеанса (например, ERROR_SERVER_DISCONNECTED после destroy)
            // не должны отклонять новый вызов. Найдено живой проверкой на Samsung.
            final SpeechRecognizer session = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
            recognizer = session;
            recognizeCall = call;
            session.setRecognitionListener(new RecognitionListener() {
                private boolean done;
                /** Завершает сеанс один раз и освобождает службу распознавания. */
                private boolean finish() {
                    if (done || recognizer != session) return false;
                    done = true;
                    recognizer = null;
                    recognizeCall = null;
                    mainHandler.post(() -> { try { session.destroy(); } catch (Exception ignored) {} });
                    return true;
                }
                @Override public void onReadyForSpeech(Bundle params) {}
                @Override public void onBeginningOfSpeech() {}
                @Override public void onRmsChanged(float rmsdB) {}
                @Override public void onBufferReceived(byte[] buffer) {}
                @Override public void onEndOfSpeech() {}
                @Override public void onPartialResults(Bundle partialResults) {}
                @Override public void onEvent(int eventType, Bundle params) {}
                @Override public void onResults(Bundle results) {
                    if (!finish()) return;
                    ArrayList<String> list = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (list == null || list.isEmpty() || list.get(0).trim().isEmpty()) { call.reject("Речь не распознана. Попробуйте ещё раз."); return; }
                    JSObject result = new JSObject(); result.put("text", list.get(0)); call.resolve(result);
                }
                @Override public void onError(int error) {
                    if (!finish()) return;
                    if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) call.reject("Речь не распознана. Попробуйте ещё раз.");
                    else if (error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED || error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE) call.reject("Русский язык для локального распознавания не загружен. Скачайте его в настройках голосового ввода.");
                    else if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) call.reject("Нет доступа к микрофону.");
                    else if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY || error == SpeechRecognizer.ERROR_SERVER_DISCONNECTED) call.reject("Служба распознавания была занята. Попробуйте ещё раз.");
                    else call.reject("Локальное распознавание не удалось (код " + error + "). Ответьте текстом.");
                }
            });
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ru-RU");
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
            session.startListening(intent);
        });
    }

    /** Уничтожает текущий сеанс (если он есть) и отклоняет его вызов. Только на главном потоке. */
    private void releaseRecognizer(String reason) {
        SpeechRecognizer old = recognizer;
        PluginCall pending = recognizeCall;
        recognizer = null;
        recognizeCall = null;
        if (old != null) { try { old.destroy(); } catch (Exception ignored) {} }
        if (pending != null) pending.reject(reason);
    }

    @PluginMethod
    public void stopRecognition(PluginCall call) {
        // stopListening завершает запись и отдаёт результат через onResults/onError текущего сеанса.
        getActivity().runOnUiThread(() -> { if (recognizer != null) recognizer.stopListening(); });
        call.resolve();
    }

    private void releaseSpeech() {
        if (tts != null) { tts.stop(); tts.shutdown(); tts = null; ttsReady = false; }
        for (PluginCall pending : speaking.values()) pending.resolve();
        speaking.clear();
        releaseRecognizer("Распознавание остановлено.");
    }

    private SharedPreferences preferences() {
        return getContext().getSharedPreferences("rehearsal-secure", Context.MODE_PRIVATE);
    }

    private SecretKey encryptionKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        if (!store.containsAlias(ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
            generator.generateKey();
        }
        return (SecretKey) store.getKey(ALIAS, null);
    }

    private String readKey() throws Exception {
        String encrypted = preferences().getString("ciphertext", null);
        String iv = preferences().getString("iv", null);
        if (encrypted == null || iv == null) return "";
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, encryptionKey(), new GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(encrypted, Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void setKey(PluginCall call) {
        String key = call.getString("key", "");
        if (!key.matches("[!-~]{10,256}")) { call.reject("Неверный формат API-ключа."); return; }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey());
            String ciphertext = Base64.encodeToString(cipher.doFinal(key.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP);
            if (!preferences().edit().putString("ciphertext", ciphertext).putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)).commit()) throw new Exception();
            call.resolve();
        } catch (Exception ignored) { call.reject("Не удалось сохранить ключ в Android Keystore."); }
    }

    @PluginMethod
    public void keyStatus(PluginCall call) {
        try { JSObject result = new JSObject(); result.put("configured", !readKey().isEmpty()); call.resolve(result); }
        catch (Exception ignored) { call.reject("Защищённый ключ недоступен. Подключите его заново."); }
    }

    @PluginMethod
    public void clearKey(PluginCall call) {
        try {
            if (!preferences().edit().clear().commit()) throw new Exception();
            KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null); store.deleteEntry(ALIAS);
            call.resolve();
        } catch (Exception ignored) { call.reject("Не удалось удалить защищённый ключ."); }
    }

    @PluginMethod
    public void request(PluginCall call) {
        final String path = call.getString("path", "");
        final String body = call.getString("body");
        final String requestId = call.getString("requestId", "");
        if (!requestId.matches("[a-zA-Z0-9-]{1,80}")) { call.reject("Неверный идентификатор запроса."); return; }
        if (!((path.equals("/models") || path.equals("/key")) && body == null || path.equals("/chat/completions") && body != null)) {
            call.reject("Недопустимый маршрут API."); return;
        }
        if (body != null) {
            try {
                if (body.getBytes(StandardCharsets.UTF_8).length > 65536) throw new Exception();
                JSONObject json = new JSONObject(body);
                JSONArray messages = json.getJSONArray("messages");
                if (messages.length() < 1 || messages.length() > 15 || json.getInt("max_tokens") > 3000 || json.getInt("max_tokens") < 1 || json.optBoolean("stream")) throw new Exception();
                for (int i = 0; i < messages.length(); i++) {
                    JSONObject message = messages.getJSONObject(i);
                    if (!(message.get("content") instanceof String) || !message.getString("role").matches("system|user|assistant")) throw new Exception();
                }
            } catch (Exception ignored) { call.reject("Допускаются только ограниченные текстовые запросы. Аудио не передаётся."); return; }
        }
        final NetworkRequest state = new NetworkRequest();
        if (networkRequests.putIfAbsent(requestId, state) != null) { call.reject("Такой запрос уже выполняется."); return; }
        network.execute(() -> {
            HttpURLConnection connection = null;
            try {
                if (state.cancelled) throw new java.io.InterruptedIOException();
                String key = readKey();
                if (key.isEmpty()) { call.reject("Добавьте ключ OpenRouter в настройках приложения."); return; }
                connection = (HttpURLConnection) new URL("https://openrouter.ai/api/v1" + path).openConnection();
                state.connection = connection;
                if (state.cancelled) throw new java.io.InterruptedIOException();
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(15000); connection.setReadTimeout(90000);
                connection.setRequestMethod(body == null ? "GET" : "POST");
                connection.setRequestProperty("Authorization", "Bearer " + key);
                if (body != null) {
                    connection.setDoOutput(true); connection.setRequestProperty("Content-Type", "application/json");
                    byte[] bytes = body.getBytes(StandardCharsets.UTF_8); connection.setFixedLengthStreamingMode(bytes.length);
                    try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
                }
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) throw new Exception();
                InputStream input = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                if (input != null) {
                    try (InputStream stream = input) {
                        byte[] buffer = new byte[8192]; int count; long deadline = SystemClock.elapsedRealtime() + 100000;
                        while ((count = stream.read(buffer)) != -1) {
                            if (state.cancelled) throw new java.io.InterruptedIOException();
                            if (output.size() + count > 8 * 1024 * 1024 || SystemClock.elapsedRealtime() > deadline) throw new Exception();
                            output.write(buffer, 0, count);
                        }
                    }
                }
                String payload = output.toString("UTF-8");
                if (path.equals("/key") && status == 200) {
                    JSONObject keyData = new JSONObject(payload).getJSONObject("data");
                    JSONObject allowed = new JSONObject();
                    for (String field : new String[]{"usage_daily", "limit_remaining", "limit", "limit_reset"}) {
                        if (keyData.has(field)) allowed.put(field, keyData.get(field));
                    }
                    payload = new JSONObject().put("data", allowed).toString();
                }
                JSObject result = new JSObject(); result.put("status", status); result.put("body", payload);
                String retry = connection.getHeaderField("Retry-After"); if (retry != null) result.put("retryAfter", retry);
                if (state.cancelled) call.reject("Запрос отменён.", "NETWORK_CANCELLED");
                else call.resolve(result);
            } catch (java.net.SocketTimeoutException ignored) { call.reject("OpenRouter не ответил за 90 секунд. Можно повторить запрос вручную или продолжить автономно.", "NETWORK_TIMEOUT"); }
            catch (javax.net.ssl.SSLException ignored) { call.reject("Не удалось установить защищённое соединение с OpenRouter. Проверьте сеть и дату телефона.", "NETWORK_TLS"); }
            catch (Exception ignored) { call.reject("Не удалось связаться с OpenRouter. Проверьте интернет или продолжите автономно.", "NETWORK_UNAVAILABLE"); }
            finally { networkRequests.remove(requestId); if (connection != null) connection.disconnect(); }
        });
    }

    @PluginMethod
    public void cancelRequest(PluginCall call) {
        NetworkRequest state = networkRequests.get(call.getString("requestId", ""));
        if (state != null) state.cancel();
        call.resolve();
    }

    @PluginMethod
    public void startRecording(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) { requestPermissionForAlias("microphone", call, "microphoneResult"); return; }
        beginRecording(call);
    }

    @PermissionCallback
    private void microphoneResult(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) beginRecording(call);
        else call.reject("Доступ к микрофону запрещён. Разрешите его в настройках Samsung → Приложения → Репетиция → Разрешения.");
    }

    private synchronized void beginRecording(PluginCall call) {
        if (recorder != null) { call.reject("Запись уже идёт."); return; }
        try {
            stoppedRecording = null;
            recordingFile = File.createTempFile("rehearsal-", ".m4a", getContext().getCacheDir());
            recorder = new MediaRecorder();
            recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
            recorder.setAudioEncodingBitRate(call.getInt("bitrate", 64000) == 128000 ? 128000 : 64000);
            recorder.setAudioSamplingRate(44100); recorder.setAudioChannels(1);
            recorder.setOutputFile(recordingFile.getAbsolutePath()); recorder.setMaxDuration(180000);
            recorder.setOnInfoListener((r, what, extra) -> { if (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED) captureRecording(); });
            recorder.setOnErrorListener((r, what, extra) -> discardRecording());
            recorder.prepare(); recorder.start(); recordingStarted = SystemClock.elapsedRealtime(); call.resolve();
        } catch (Exception ignored) { discardRecording(); call.reject("Не удалось начать запись. Проверьте разрешение микрофона и свободное место."); }
    }

    private synchronized void captureRecording() {
        if (recorder == null) return;
        try {
            recorder.stop(); recorder.release(); recorder = null;
            if (recordingFile == null || recordingFile.length() == 0 || recordingFile.length() > 4 * 1024 * 1024) throw new Exception();
            byte[] bytes;
            try (FileInputStream input = new FileInputStream(recordingFile)) { bytes = new byte[(int) recordingFile.length()]; int offset = 0, count; while (offset < bytes.length && (count = input.read(bytes, offset, bytes.length - offset)) != -1) offset += count; if (offset != bytes.length) throw new Exception(); }
            stoppedRecording = new JSObject(); stoppedRecording.put("base64", Base64.encodeToString(bytes, Base64.NO_WRAP));
            stoppedRecording.put("mimeType", "audio/mp4"); stoppedRecording.put("seconds", Math.max(1, (SystemClock.elapsedRealtime() - recordingStarted) / 1000.0));
        } catch (Exception ignored) { stoppedRecording = null; }
        finally { if (recorder != null) { recorder.release(); recorder = null; } if (recordingFile != null) { recordingFile.delete(); recordingFile = null; } }
    }

    @PluginMethod
    public synchronized void stopRecording(PluginCall call) {
        captureRecording();
        if (stoppedRecording == null) { call.reject("Запись слишком короткая или была прервана. Попробуйте записать ещё раз."); return; }
        call.resolve(stoppedRecording); stoppedRecording = null;
    }

    private synchronized void discardRecording() {
        if (recorder != null) { try { recorder.stop(); } catch (Exception ignored) {} recorder.release(); recorder = null; }
        if (recordingFile != null) { recordingFile.delete(); recordingFile = null; }
        stoppedRecording = null;
    }

    @PluginMethod
    public void cancelRecording(PluginCall call) { discardRecording(); call.resolve(); }
    @PluginMethod
    public void exportFile(PluginCall call) {
        String filename = call.getString("filename", "rehearsal-export.json");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String base64 = call.getString("base64", "");
        if (base64.length() > 12 * 1024 * 1024 || !filename.matches("[a-zA-Z0-9._-]{1,150}")) { call.reject("Файл слишком большой или имя недопустимо."); return; }
        File prepared = null;
        try {
            prepared = File.createTempFile("rehearsal-export-", ".tmp", getContext().getCacheDir());
            try (OutputStream output = new java.io.FileOutputStream(prepared)) {
                output.write(Base64.decode(base64, Base64.NO_WRAP));
            }
            // Capacitor persists plugin options in Activity state. Large base64 was
            // copied twice into Binder and caused TransactionTooLargeException.
            call.getData().remove("base64");
            call.getData().put("exportCacheFile", prepared.getName());
        } catch (Exception ignored) {
            if (prepared != null) prepared.delete();
            call.reject("Не удалось подготовить файл для экспорта."); return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE); intent.setType(mimeType); intent.putExtra(Intent.EXTRA_TITLE, filename);
        startActivityForResult(call, intent, "exportResult");
    }
    @ActivityCallback
    private void exportResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String cached = call.getString("exportCacheFile", "");
        if (!cached.matches("rehearsal-export-[a-zA-Z0-9-]+\\.tmp")) { call.reject("Временный файл экспорта недоступен."); return; }
        File prepared = new File(getContext().getCacheDir(), cached);
        try {
            if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) { call.reject("Сохранение отменено."); return; }
            try (InputStream input = new FileInputStream(prepared);
                 OutputStream output = getContext().getContentResolver().openOutputStream(result.getData().getData())) {
                if (output == null) throw new Exception();
                byte[] buffer = new byte[8192]; int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            }
            call.resolve();
        } catch (Exception ignored) { call.reject("Не удалось сохранить файл."); }
        finally { prepared.delete(); }
    }
    @Override protected void handleOnPause() {
        captureRecording();
        if (tts != null) tts.stop();
        getActivity().runOnUiThread(() -> releaseRecognizer("Распознавание остановлено: приложение ушло в фон."));
    }
    @Override protected void handleOnDestroy() {
        discardRecording(); releaseSpeech();
        for (NetworkRequest request : networkRequests.values()) request.cancel();
        network.shutdownNow();
    }
}
