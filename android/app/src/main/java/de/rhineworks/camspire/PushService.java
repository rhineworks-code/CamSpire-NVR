package de.rhineworks.camspire;

import androidx.annotation.NonNull;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** Empfängt die Meldungen des CamSpire-Servers über Firebase. */
public class PushService extends FirebaseMessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage msg) {
        if (!msg.getData().isEmpty()) Notifications.show(this, msg.getData());
    }

    @Override
    public void onNewToken(@NonNull String token) {
        RegisterActivity.updateToken(this, token);
    }
}
