# Tesserae Dashboard

Shows a Tesserae dashboard as the reader's sleep screen. Each time the reader goes to sleep it joins Wi-Fi, downloads the current dashboard and draws it.

Tesserae is a self-hosted server that composes dashboards for e-paper screens: weather, calendars, to-do lists, home status and more. You need a Tesserae server, version 0.498.0 or later, that the reader can reach on your network.

## Setup

- Turn plugins on: Settings, Connectivity, Plugins, Enabled.
- Open the reader's web page (File Transfer), go to Plugins and find Tesserae Dashboard.
- Enter your Tesserae server address. For other screen sizes choose Reader → Custom size and enter the sleep image width and height in pixels before pressing Pair. Existing server registrations keep their dimensions.
- In Tesserae, open Settings, Devices and press Register on the new reader. The web page finishes pairing by itself. A 6-digit code from Tesserae works too.
- Set the sleep screen to Custom: Settings, Display, Sleep Screen.

## Using it

- Sleep the reader to see the latest dashboard.
- Home, Plugins, Tesserae Dashboard lists your dashboards. Pick one and it appears the next time the reader sleeps.
- If Wi-Fi or the server cannot be reached, the last dashboard stays on screen.

## Limits

- The reader fetches only when it goes to sleep. It does not wake on a timer.
- The sleep-time Wi-Fi join needs at least 20% battery and the last network you connected to, and gives up after 10 seconds.
- Battery level is not reported to Tesserae.

## Privacy

The plugin talks only to the Tesserae server you enter. The server address and pairing token are stored in the plugin folder on the SD card.
