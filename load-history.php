<?php
// Liefert den gespeicherten Verlauf aus der SQLite-Datenbank (alle Daten, chronologisch sortiert)
require_once __DIR__ . '/db.php';

header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Cache-Control: no-store');

$pdo = getDb();

$stmt = $pdo->query('SELECT t, min, max, outdoor, activity, vorlauf, ruecklauf, datum FROM history ORDER BY t ASC');
$rows = $stmt->fetchAll(PDO::FETCH_ASSOC);

$result = [];
foreach ($rows as $r) {
    $result[] = [
        't' => (int)$r['t'],
        'min' => $r['min'] !== null ? (float)$r['min'] : null,
        'max' => $r['max'] !== null ? (float)$r['max'] : null,
        'outdoor' => $r['outdoor'] !== null ? (float)$r['outdoor'] : null,
        'activity' => $r['activity'] !== null ? (float)$r['activity'] : null,
        'vorlauf' => $r['vorlauf'] !== null ? (float)$r['vorlauf'] : null,
        'ruecklauf' => $r['ruecklauf'] !== null ? (float)$r['ruecklauf'] : null,
        'datum' => $r['datum'],
    ];
}

echo json_encode($result);
?>