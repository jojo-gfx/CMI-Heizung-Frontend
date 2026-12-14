<?php
// Einmalige Hinterlegung des Session-Cookies. Danach funktioniert das Dashboard
// in jedem Tab automatisch, ohne den Cookie erneut zu übergeben.
$msg = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $c = isset($_POST['cookie']) ? trim($_POST['cookie']) : '';
    if ($c !== '') {
        file_put_contents(__DIR__ . '/session.cookie', $c);
        $msg = 'Cookie gespeichert. Dashboard kann jetzt Live-Daten abrufen.';
    } else {
        $msg = 'Bitte einen Cookie-Wert eingeben.';
    }
}
$cur = is_readable(__DIR__ . '/session.cookie') ? trim(file_get_contents(__DIR__ . '/session.cookie')) : '';
?>
<!DOCTYPE html>
<html lang="de">
<head><meta charset="UTF-8"><title>Session-Setup</title>
<style>
body{font-family:sans-serif;background:#0b0e14;color:#e8ecf4;padding:40px;max-width:700px;margin:0 auto;}
input,button{width:100%;padding:10px;margin:8px 0;border-radius:8px;border:1px solid #232b3d;background:#11151f;color:#e8ecf4;font-family:monospace;}
button{cursor:pointer;background:#1e2a3a;}
.ok{color:#4ade80;margin:10px 0;}
</style>
</head>
<body>
<h1>Session-Cookie hinterlegen (einmalig)</h1>
<p>1. In einem Browser-Tab bei der Heizungssteuerung einloggen.<br>
2. DevTools (F12) → Application/Storage → Cookies → Domain der Heizungssteuerung.<br>
3. Den Wert des Session-Cookies (z. B. <code>PHPSESSID=abc…</code> oder komplette Cookie-Zeile) hier einfügen.</p>
<?php if ($msg): ?><p class="ok"><?php echo htmlspecialchars($msg); ?></p><?php endif; ?>
<form method="post">
  <label>Cookie:</label>
  <input name="cookie" value="<?php echo htmlspecialchars($cur); ?>" placeholder="PHPSESSID=...; cooklang=0" />
  <button type="submit">Speichern</button>
</form>
<p><a href="index.html" style="color:#818cf8;">→ Zum Dashboard</a></p>
</body>
</html>