<?php
// Gemeinsame SQLite-Datenbankverbindung fuer das Heizungs-Dashboard
// Datenbankdatei: data/history.db

$dbFile = __DIR__ . '/data/history.db';

function getDb() {
    global $dbFile;
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    try {
        $pdo = new PDO('sqlite:' . $dbFile);
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->exec('CREATE TABLE IF NOT EXISTS history (
            t INTEGER PRIMARY KEY,
            min REAL,
            max REAL,
            outdoor REAL,
            activity REAL,
            vorlauf REAL,
            ruecklauf REAL,
            datum TEXT
        )');
        $pdo->exec('CREATE INDEX IF NOT EXISTS idx_t ON history(t)');
        // Migration: Spalten nachruesten, falls Tabelle alt ist
        $cols = $pdo->query("PRAGMA table_info(history)")->fetchAll(PDO::FETCH_ASSOC);
        $colNames = array_column($cols, 'name');
        if (!in_array('vorlauf', $colNames)) {
            $pdo->exec('ALTER TABLE history ADD COLUMN vorlauf REAL');
        }
        if (!in_array('ruecklauf', $colNames)) {
            $pdo->exec('ALTER TABLE history ADD COLUMN ruecklauf REAL');
        }
        if (!in_array('datum', $colNames)) {
            $pdo->exec('ALTER TABLE history ADD COLUMN datum TEXT');
            $pdo->exec("UPDATE history SET datum = datetime(t/1000, 'unixepoch', 'localtime') WHERE datum IS NULL");
        }
        if (!in_array('outdoor', $colNames)) {
            $pdo->exec('ALTER TABLE history ADD COLUMN outdoor REAL');
        }
        if (!in_array('activity', $colNames)) {
            $pdo->exec('ALTER TABLE history ADD COLUMN activity REAL');
        }
    } catch (PDOException $e) {
        http_response_code(500);
        echo json_encode(['error' => $e->getMessage()]);
        exit;
    }
    return $pdo;
}
?>