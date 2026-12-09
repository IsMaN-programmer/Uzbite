package uz.uzbite.device;

import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.Closeable;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

// Serves the packaged web assets on the device loopback interface.
final class LocalSiteServer implements Closeable {
    static final int PORT = 43192;
    static final String HOST = "localhost:" + PORT;

    interface Assets {
        InputStream open(String path) throws IOException;
    }

    private final Assets assets;
    private final ServerSocket listener;
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(6, 6, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(24));

    LocalSiteServer(Assets assets) throws IOException {
        this.assets = assets;
        listener = new ServerSocket();
        try {
            listener.setReuseAddress(true);
            listener.bind(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), PORT));
        } catch (IOException error) {
            listener.close();
            throw error;
        }
        new Thread(this::accept, "uzbite-local-assets").start();
    }

    private void accept() {
        while (!listener.isClosed()) {
            try {
                Socket client = listener.accept();
                try {
                    workers.execute(() -> respond(client));
                } catch (RejectedExecutionException error) {
                    client.close();
                }
            } catch (IOException error) {
                break;
            }
        }
    }

    private void respond(Socket client) {
        try (Socket socket = client) {
            socket.setSoTimeout(4000);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = new BufferedOutputStream(socket.getOutputStream());
            String[] request = readLine(in).split(" ", 3);
            if (request.length != 3) return;
            String host = "", range = "";
            for (int count = 0; ; count++) {
                String header = readLine(in);
                if (header.isEmpty()) break;
                if (count >= 32) return;
                int colon = header.indexOf(':');
                if (colon < 0) return;
                String name = header.substring(0, colon).toLowerCase(Locale.ROOT);
                if (name.equals("host")) host = header.substring(colon + 1).trim();
                if (name.equals("range")) range = header.substring(colon + 1).trim();
            }

            boolean head = request[0].equals("HEAD");
            if (!HOST.equalsIgnoreCase(host)) { headers(out, "403 Forbidden", "text/plain", 0, ""); return; }
            if (!head && !request[0].equals("GET")) { headers(out, "405 Method Not Allowed", "text/plain", 0, "Allow: GET, HEAD\r\n"); return; }
            String path = request[1].split("\\?", 2)[0];
            if (!path.matches("/[A-Za-z0-9/._-]*") || path.startsWith("//") || path.contains("..") || path.equals("/api") || path.startsWith("/api/")) {
                headers(out, "404 Not Found", "text/plain", 0, "");
                return;
            }
            // Saved carts and orders can still point to the previous release's image path.
            if (path.startsWith("/images/demo/")) path = "/images/catalog/" + path.substring("/images/demo/".length());
            String file = path.contains(".") ? path.substring(1) : "index.html";
            InputStream asset;
            try {
                asset = assets.open(file);
            } catch (IOException error) {
                headers(out, "404 Not Found", "text/plain", 0, "");
                return;
            }
            try (InputStream contents = asset) {
                long size = contents.available();
                long start = 0, end = size - 1;
                String extra = file.startsWith("assets/") || file.startsWith("media/")
                    ? "Cache-Control: public, max-age=86400\r\n" : "Cache-Control: no-cache\r\n";
                if (!range.isEmpty()) {
                    long[] interval = byteRange(range, size);
                    if (interval == null) {
                        headers(out, "416 Range Not Satisfiable", "text/plain", 0, "Content-Range: bytes */" + size + "\r\n");
                        return;
                    }
                    start = interval[0];
                    end = interval[1];
                    extra += "Content-Range: bytes " + start + "-" + end + "/" + size + "\r\n";
                }
                long length = end - start + 1;
                headers(out, range.isEmpty() ? "200 OK" : "206 Partial Content", contentType(file), length, extra);
                if (head) return;
                while (start > 0) {
                    long skipped = contents.skip(start);
                    if (skipped > 0) start -= skipped;
                    else if (contents.read() != -1) start--;
                    else throw new EOFException();
                }
                byte[] buffer = new byte[65536];
                while (length > 0) {
                    int read = contents.read(buffer, 0, (int) Math.min(buffer.length, length));
                    if (read < 0) break;
                    out.write(buffer, 0, read);
                    length -= read;
                }
                out.flush();
            }
        } catch (IOException ignored) {
            // WebView closes requests when a video or screen is left.
        }
    }

    private static String readLine(InputStream in) throws IOException {
        StringBuilder line = new StringBuilder();
        for (int i = 0; i < 4096; i++) {
            int value = in.read();
            if (value < 0) throw new EOFException();
            if (value == '\n') return line.toString();
            if (value != '\r') line.append((char) value);
        }
        throw new IOException("Request line too long");
    }

    private static long[] byteRange(String header, long size) {
        if (!header.matches("bytes=[0-9]*-[0-9]*") || size == 0) return null;
        String[] bounds = header.substring(6).split("-", -1);
        try {
            long start = bounds[0].isEmpty() ? Math.max(0, size - Long.parseLong(bounds[1])) : Long.parseLong(bounds[0]);
            long end = bounds[0].isEmpty() || bounds[1].isEmpty() ? size - 1 : Math.min(size - 1, Long.parseLong(bounds[1]));
            return start <= end ? new long[] {start, end} : null;
        } catch (NumberFormatException error) {
            return null;
        }
    }

    private static void headers(OutputStream out, String status, String mime, long size, String extra) throws IOException {
        String value = "HTTP/1.1 " + status + "\r\nContent-Type: " + mime + "\r\nContent-Length: " + size
            + "\r\nAccept-Ranges: bytes\r\nConnection: close\r\nX-Content-Type-Options: nosniff\r\n" + extra + "\r\n";
        out.write(value.getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private static String contentType(String path) {
        if (path.endsWith(".html")) return "text/html; charset=utf-8";
        if (path.endsWith(".js")) return "text/javascript; charset=utf-8";
        if (path.endsWith(".css")) return "text/css; charset=utf-8";
        if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "image/jpeg";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".webp")) return "image/webp";
        if (path.endsWith(".mp4")) return "video/mp4";
        if (path.endsWith(".json")) return "application/json";
        if (path.endsWith(".ttf")) return "font/ttf";
        if (path.endsWith(".txt")) return "text/plain; charset=utf-8";
        return "application/octet-stream";
    }

    @Override
    public void close() throws IOException {
        listener.close();
        workers.shutdown();
    }
}
