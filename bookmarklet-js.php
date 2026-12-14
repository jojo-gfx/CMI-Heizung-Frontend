<?php
header("Content-Type: application/javascript; charset=utf-8");
header("Access-Control-Allow-Origin: *");
header("Cache-Control: no-cache, no-store, must-revalidate");
readfile(__DIR__ . "/bookmarklet.js");
?>
