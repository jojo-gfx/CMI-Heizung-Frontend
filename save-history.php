<?php
// Speichert Messpunkte in der SQLite-Datenbank (data/history.db)
require_once __DIR__ . '/db.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { http_response_code(204); exit; }

$raw = file_get_contents('php://input');
$payload = json_decode($raw, true);
$incoming = isset($payload['history']) && is_array($payload['history']) ? $payload['history'] : (is_array($payload) ? $payload : []);

$pdo = getDb();

// Upsert
$stmt = $pdo->prepare('INSERT INTO history (t, min, max, outdoor, activity, vorlauf, ruecklauf, datum) VALUES (:t, :min, :max, :outdoor, :activity, :vorlauf, :ruecklauf, :datum)
    ON CONFLICT(t) DO UPDATE SET min=:min, max=:max, outdoor=:outdoor, activity=:activity, vorlauf=:vorlauf, ruecklauf=:ruecklauf, datum=:datum');

foreach ($incoming as $p) {
    if (!isset($p['t'])) continue;
    $t = (int)$p['t'];
    $datum = isset($p['datum']) ? $p['datum'] : date('Y-m-d H:i:s', (int)($t / 1000));
    $stmt->execute([
        ':t' => $t,
        ':min' => isset($p['min']) && $p['min'] !== null ? (float)$p['min'] : null,
        ':max' => isset($p['max']) && $p['max'] !== null ? (float)$p['max'] : null,
        ':outdoor' => isset($p['outdoor']) && $p['outdoor'] !== null ? (float)$p['outdoor'] : null,
        ':activity' => isset($p['activity']) && $p['activity'] !== null ? (float)$p['activity'] : null,
        ':vorlauf' => isset($p['vorlauf']) && $p['vorlauf'] !== null ? (float)$p['vorlauf'] : null,
        ':ruecklauf' => isset($p['ruecklauf']) && $p['ruecklauf'] !== null ? (float)$p['ruecklauf'] : null,
        ':datum' => $datum,
    ]);
}

$count = (int)$pdo->query('SELECT COUNT(*) FROM history')->fetchColumn();

echo json_encode(['ok' => true, 'count' => $count]);
?>