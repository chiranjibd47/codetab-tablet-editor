package main

import (
	"bufio"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/creack/pty"
	"github.com/gorilla/websocket"
)

const (
	agentVersion = "2.0.0"
	maxFileBytes = 5 * 1024 * 1024
)

type Config struct {
	Token string `json:"token"`
	Root  string `json:"root"`
	Addr  string `json:"addr"`
}

type Server struct {
	root       string
	token      string
	upgrader   websocket.Upgrader
	skipDirs   map[string]bool
	configPath string
}

type TreeNode struct {
	Name     string     `json:"name"`
	Path     string     `json:"path"`
	IsDir    bool       `json:"isDir"`
	Size     int64      `json:"size,omitempty"`
	Children []TreeNode `json:"children,omitempty"`
}

type SearchHit struct {
	Path string `json:"path"`
	Line int    `json:"line"`
	Text string `json:"text"`
}

type GitFile struct {
	Path   string `json:"path"`
	Status string `json:"status"`
	Staged bool   `json:"staged"`
}

type WSResizeMsg struct {
	Type string `json:"type"`
	Cols uint16 `json:"cols"`
	Rows uint16 `json:"rows"`
}

func main() {
	home, _ := os.UserHomeDir()
	defaultCfgDir := filepath.Join(home, ".codetab-agent")
	defaultCfgPath := filepath.Join(defaultCfgDir, "config.json")
	defaultRoot := filepath.Join(home, "projects")

	addrFlag := flag.String("addr", ":7432", "Listen address (e.g. :7432 or 127.0.0.1:7432)")
	rootFlag := flag.String("root", "", "Workspace root directory (default: ~/projects or saved config)")
	tokenFlag := flag.String("token", "", "Auth token (or CODETAB_TOKEN env; auto-generated if empty)")
	cfgFlag := flag.String("config", defaultCfgPath, "Config JSON path")
	tlsCertFlag := flag.String("tls-cert", "", "Path to TLS certificate PEM")
	tlsKeyFlag := flag.String("tls-key", "", "Path to TLS private key PEM")
	selfSignedFlag := flag.Bool("self-signed", false, "Auto-generate and use a self-signed TLS cert for HTTPS/WSS")
	printTokenFlag := flag.Bool("print-token", false, "Print active auth token and exit")
	flag.Parse()

	cfg := loadOrCreateConfig(*cfgFlag, *addrFlag, *rootFlag, *tokenFlag, defaultRoot)
	if envTok := strings.TrimSpace(os.Getenv("CODETAB_TOKEN")); envTok != "" {
		cfg.Token = envTok
	}
	if *tokenFlag != "" {
		cfg.Token = strings.TrimSpace(*tokenFlag)
	}
	if *rootFlag != "" {
		cfg.Root = expandHome(*rootFlag)
	}
	if *addrFlag != "" && *addrFlag != ":7432" {
		cfg.Addr = *addrFlag
	}
	if cfg.Addr == "" {
		cfg.Addr = ":7432"
	}

	absRoot, err := filepath.Abs(expandHome(cfg.Root))
	if err != nil {
		log.Fatalf("invalid root: %v", err)
	}
	if err := os.MkdirAll(absRoot, 0o755); err != nil {
		log.Fatalf("cannot create root directory %s: %v", absRoot, err)
	}
	if real, err := filepath.EvalSymlinks(absRoot); err == nil {
		absRoot = real
	}
	cfg.Root = absRoot
	_ = saveConfig(*cfgFlag, cfg)

	if *printTokenFlag {
		fmt.Println(cfg.Token)
		return
	}

	srv := &Server{
		root:       absRoot,
		token:      cfg.Token,
		configPath: *cfgFlag,
		upgrader: websocket.Upgrader{
			ReadBufferSize:  8192,
			WriteBufferSize: 8192,
			CheckOrigin:     func(r *http.Request) bool { return true },
		},
		skipDirs: map[string]bool{
			".git":         true,
			"node_modules": true,
			".next":        true,
			"dist":         true,
			"build":        true,
			".cache":       true,
			"__pycache__":  true,
			".gradle":      true,
			"target":       true,
			".venv":        true,
			"venv":         true,
		},
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/api/ping", srv.withCORS(srv.withAuth(srv.handlePing)))
	mux.HandleFunc("/api/tree", srv.withCORS(srv.withAuth(srv.handleTree)))
	mux.HandleFunc("/api/file", srv.withCORS(srv.withAuth(srv.handleFile)))
	mux.HandleFunc("/api/mkdir", srv.withCORS(srv.withAuth(srv.handleMkdir)))
	mux.HandleFunc("/api/rename", srv.withCORS(srv.withAuth(srv.handleRename)))
	mux.HandleFunc("/api/search", srv.withCORS(srv.withAuth(srv.handleSearch)))
	mux.HandleFunc("/api/git/status", srv.withCORS(srv.withAuth(srv.handleGitStatus)))
	mux.HandleFunc("/api/git/diff", srv.withCORS(srv.withAuth(srv.handleGitDiff)))
	mux.HandleFunc("/api/git/stage", srv.withCORS(srv.withAuth(srv.handleGitStage)))
	mux.HandleFunc("/api/git/unstage", srv.withCORS(srv.withAuth(srv.handleGitUnstage)))
	mux.HandleFunc("/api/git/commit", srv.withCORS(srv.withAuth(srv.handleGitCommit)))
	mux.HandleFunc("/api/git/push", srv.withCORS(srv.withAuth(srv.handleGitPush)))
	mux.HandleFunc("/api/git/pull", srv.withCORS(srv.withAuth(srv.handleGitPull)))
	mux.HandleFunc("/ws/terminal", srv.withAuth(srv.handleTerminalWS))
	mux.HandleFunc("/preview/", srv.handlePreviewProxy)
	mux.HandleFunc("/", srv.withCORS(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.URL.Path == "/" {
			writeJSON(w, http.StatusOK, map[string]any{
				"service": "codetab-agent",
				"version": agentVersion,
				"status":  "running",
			})
			return
		}
		http.NotFound(w, r)
	}))

	scheme := "http"
	var tlsCfg *tls.Config
	certPath := *tlsCertFlag
	keyPath := *tlsKeyFlag

	if *selfSignedFlag && (certPath == "" || keyPath == "") {
		certPath = filepath.Join(filepath.Dir(*cfgFlag), "selfsigned-cert.pem")
		keyPath = filepath.Join(filepath.Dir(*cfgFlag), "selfsigned-key.pem")
		if err := ensureSelfSignedCert(certPath, keyPath); err != nil {
			log.Fatalf("failed to create self-signed cert: %v", err)
		}
	}
	if certPath != "" && keyPath != "" {
		scheme = "https"
		cert, err := tls.LoadX509KeyPair(certPath, keyPath)
		if err != nil {
			log.Fatalf("failed to load TLS cert/key: %v", err)
		}
		tlsCfg = &tls.Config{Certificates: []tls.Certificate{cert}}
	}

	httpServer := &http.Server{
		Addr:              cfg.Addr,
		Handler:           mux,
		TLSConfig:         tlsCfg,
		ReadHeaderTimeout: 15 * time.Second,
	}

	log.Printf("====================================================")
	log.Printf("  CodeTab Remote Agent v%s", agentVersion)
	log.Printf("  Listen:    %s://%s", scheme, displayAddr(cfg.Addr))
	log.Printf("  Workspace: %s", cfg.Root)
	log.Printf("  Token:     %s", cfg.Token)
	log.Printf("  Config:    %s", *cfgFlag)
	log.Printf("====================================================")
	if scheme == "http" {
		log.Printf("Tip: Put behind Caddy/Nginx HTTPS for encrypted wss:// in production.")
	}

	if tlsCfg != nil {
		log.Fatal(httpServer.ListenAndServeTLS("", ""))
	} else {
		log.Fatal(httpServer.ListenAndServe())
	}
}

func displayAddr(addr string) string {
	if strings.HasPrefix(addr, ":") {
		return "0.0.0.0" + addr
	}
	return addr
}

func expandHome(p string) string {
	if strings.HasPrefix(p, "~/") || p == "~" {
		home, _ := os.UserHomeDir()
		if p == "~" {
			return home
		}
		return filepath.Join(home, p[2:])
	}
	return p
}

func randomToken() string {
	b := make([]byte, 24)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func loadOrCreateConfig(path, addrFlag, rootFlag, tokenFlag, defaultRoot string) Config {
	var cfg Config
	if raw, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(raw, &cfg)
	}
	if cfg.Token == "" {
		if tokenFlag != "" {
			cfg.Token = tokenFlag
		} else {
			cfg.Token = randomToken()
		}
	}
	if cfg.Root == "" {
		if rootFlag != "" {
			cfg.Root = rootFlag
		} else {
			cfg.Root = defaultRoot
		}
	}
	if cfg.Addr == "" {
		cfg.Addr = addrFlag
	}
	return cfg
}

func saveConfig(path string, cfg Config) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(path, data, 0o600)
}

func ensureSelfSignedCert(certPath, keyPath string) error {
	if _, err := os.Stat(certPath); err == nil {
		if _, err := os.Stat(keyPath); err == nil {
			return nil
		}
	}
	if err := os.MkdirAll(filepath.Dir(certPath), 0o700); err != nil {
		return err
	}
	priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return err
	}
	serial, _ := rand.Int(rand.Reader, new(big.Int).Lsh(big.NewInt(1), 128))
	tmpl := x509.Certificate{
		SerialNumber: serial,
		Subject:      pkix.Name{CommonName: "CodeTab Remote Agent"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(365 * 24 * time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		IPAddresses:  []net.IP{net.ParseIP("127.0.0.1")},
		DNSNames:     []string{"localhost"},
	}
	der, err := x509.CreateCertificate(rand.Reader, &tmpl, &tmpl, &priv.PublicKey, priv)
	if err != nil {
		return err
	}
	cf, err := os.OpenFile(certPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	defer cf.Close()
	_ = pem.Encode(cf, &pem.Block{Type: "CERTIFICATE", Bytes: der})

	kb, err := x509.MarshalECPrivateKey(priv)
	if err != nil {
		return err
	}
	kf, err := os.OpenFile(keyPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	defer kf.Close()
	return pem.Encode(kf, &pem.Block{Type: "EC PRIVATE KEY", Bytes: kb})
}

func (s *Server) withCORS(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin == "" {
			origin = "*"
		}
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Credentials", "true")
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next(w, r)
	}
}

func (s *Server) extractToken(r *http.Request) string {
	auth := r.Header.Get("Authorization")
	if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
		return strings.TrimSpace(auth[7:])
	}
	if q := strings.TrimSpace(r.URL.Query().Get("token")); q != "" {
		return q
	}
	if c, err := r.Cookie("codetab_token"); err == nil {
		return strings.TrimSpace(c.Value)
	}
	return ""
}

func (s *Server) tokenValid(got string) bool {
	if got == "" || len(got) != len(s.token) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(got), []byte(s.token)) == 1
}

func (s *Server) withAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.tokenValid(s.extractToken(r)) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized: invalid token"})
			return
		}
		next(w, r)
	}
}

func (s *Server) safePath(rel string) (string, error) {
	cleaned := filepath.Clean(strings.TrimPrefix(rel, "/"))
	if cleaned == "." || cleaned == "" {
		return s.root, nil
	}
	if strings.HasPrefix(cleaned, "..") {
		return "", errors.New("path escapes workspace root")
	}
	full := filepath.Join(s.root, cleaned)
	// Verify resolved symlink if target exists
	if eval, err := filepath.EvalSymlinks(full); err == nil {
		if eval != s.root && !strings.HasPrefix(eval, s.root+string(filepath.Separator)) {
			return "", errors.New("symlink escapes workspace root")
		}
		return eval, nil
	}
	// Verify parent resolves inside root
	abs, err := filepath.Abs(full)
	if err != nil {
		return "", err
	}
	if abs != s.root && !strings.HasPrefix(abs, s.root+string(filepath.Separator)) {
		return "", errors.New("path escapes workspace root")
	}
	return abs, nil
}

func (s *Server) relPath(abs string) string {
	rel, err := filepath.Rel(s.root, abs)
	if err != nil || rel == "." {
		return ""
	}
	return filepath.ToSlash(rel)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func detectToolVersion(name string, args ...string) string {
	if _, err := exec.LookPath(name); err != nil {
		return ""
	}
	out, err := exec.Command(name, args...).CombinedOutput()
	if err != nil {
		return "installed"
	}
	line := strings.TrimSpace(strings.Split(string(out), "\n")[0])
	return line
}

func (s *Server) handlePing(w http.ResponseWriter, r *http.Request) {
	tools := map[string]string{
		"node":    detectToolVersion("node", "-v"),
		"npm":     detectToolVersion("npm", "-v"),
		"python3": detectToolVersion("python3", "--version"),
		"git":     detectToolVersion("git", "--version"),
		"go":      detectToolVersion("go", "version"),
		"rg":      detectToolVersion("rg", "--version"),
		"java":    detectToolVersion("java", "-version"),
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": agentVersion,
		"os":      runtime.GOOS,
		"arch":    runtime.GOARCH,
		"root":    s.root,
		"tools":   tools,
	})
}

func (s *Server) handleTree(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	depth := 2
	if d, err := strconv.Atoi(r.URL.Query().Get("depth")); err == nil && d >= 1 && d <= 5 {
		depth = d
	}
	showIgnored := r.URL.Query().Get("showIgnored") == "1"
	dir, err := s.safePath(rel)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	nodes, err := s.readDirRecursive(dir, depth, showIgnored)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"root":  s.root,
		"path":  s.relPath(dir),
		"nodes": nodes,
	})
}

func (s *Server) readDirRecursive(dir string, depth int, showIgnored bool) ([]TreeNode, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	nodes := make([]TreeNode, 0, len(entries))
	for _, entry := range entries {
		name := entry.Name()
		isDir := entry.IsDir()
		if isDir && !showIgnored && s.skipDirs[name] {
			continue
		}
		full := filepath.Join(dir, name)
		node := TreeNode{
			Name:  name,
			Path:  s.relPath(full),
			IsDir: isDir,
		}
		if isDir {
			if depth > 1 {
				if kids, err := s.readDirRecursive(full, depth-1, showIgnored); err == nil {
					node.Children = kids
				}
			}
		} else if info, err := entry.Info(); err == nil {
			node.Size = info.Size()
		}
		nodes = append(nodes, node)
	}
	sort.Slice(nodes, func(i, j int) bool {
		if nodes[i].IsDir != nodes[j].IsDir {
			return nodes[i].IsDir
		}
		return strings.ToLower(nodes[i].Name) < strings.ToLower(nodes[j].Name)
	})
	return nodes, nil
}

func (s *Server) handleFile(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		rel := r.URL.Query().Get("path")
		full, err := s.safePath(rel)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		info, err := os.Stat(full)
		if err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}
		if info.IsDir() {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path is a directory"})
			return
		}
		if info.Size() > maxFileBytes {
			writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"error": "file exceeds 5 MB limit"})
			return
		}
		data, err := os.ReadFile(full)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"path":    s.relPath(full),
			"content": string(data),
			"size":    len(data),
		})

	case http.MethodPut:
		var body struct {
			Path    string `json:"path"`
			Content string `json:"content"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, maxFileBytes*2)).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if strings.TrimSpace(body.Path) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "path required"})
			return
		}
		full, err := s.safePath(body.Path)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		if err := os.WriteFile(full, []byte(body.Content), 0o644); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "path": s.relPath(full)})

	case http.MethodDelete:
		rel := r.URL.Query().Get("path")
		if strings.TrimSpace(rel) == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "cannot delete workspace root"})
			return
		}
		full, err := s.safePath(rel)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		if full == s.root {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "cannot delete workspace root"})
			return
		}
		if err := os.RemoveAll(full); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})

	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
	}
}

func (s *Server) handleMkdir(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}
	var body struct {
		Path string `json:"path"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	full, err := s.safePath(body.Path)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if err := os.MkdirAll(full, 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "path": s.relPath(full)})
}

func (s *Server) handleRename(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}
	var body struct {
		From string `json:"from"`
		To   string `json:"to"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	fromPath, err := s.safePath(body.From)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	toPath, err := s.safePath(body.To)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}
	if err := os.MkdirAll(filepath.Dir(toPath), 0o755); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	if err := os.Rename(fromPath, toPath); err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "path": s.relPath(toPath)})
}

func (s *Server) handleSearch(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if len(q) < 2 {
		writeJSON(w, http.StatusOK, map[string]any{"hits": []SearchHit{}})
		return
	}
	maxHits := 120
	if m, err := strconv.Atoi(r.URL.Query().Get("max")); err == nil && m > 0 && m <= 500 {
		maxHits = m
	}

	hits := []SearchHit{}
	if _, err := exec.LookPath("rg"); err == nil {
		cmd := exec.Command("rg", "--line-number", "--no-heading", "--fixed-strings", "--ignore-case",
			"--max-count", "8", "--color", "never", q, ".")
		cmd.Dir = s.root
		out, _ := cmd.Output()
		scanner := bufio.NewScanner(strings.NewReader(string(out)))
		for scanner.Scan() && len(hits) < maxHits {
			parts := strings.SplitN(scanner.Text(), ":", 3)
			if len(parts) < 3 {
				continue
			}
			ln, _ := strconv.Atoi(parts[1])
			p := filepath.ToSlash(strings.TrimPrefix(parts[0], "./"))
			hits = append(hits, SearchHit{Path: p, Line: ln, Text: strings.TrimSpace(parts[2])})
		}
		writeJSON(w, http.StatusOK, map[string]any{"engine": "rg", "hits": hits})
		return
	}

	lowerQ := strings.ToLower(q)
	_ = filepath.WalkDir(s.root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || len(hits) >= maxHits {
			return nil
		}
		if d.IsDir() {
			if s.skipDirs[d.Name()] {
				return filepath.SkipDir
			}
			return nil
		}
		info, err := d.Info()
		if err != nil || info.Size() > 1024*1024 {
			return nil
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return nil
		}
		lines := strings.Split(string(data), "\n")
		for idx, line := range lines {
			if len(hits) >= maxHits {
				break
			}
			if strings.Contains(strings.ToLower(line), lowerQ) {
				hits = append(hits, SearchHit{
					Path: s.relPath(path),
					Line: idx + 1,
					Text: strings.TrimSpace(line),
				})
			}
		}
		return nil
	})
	writeJSON(w, http.StatusOK, map[string]any{"engine": "go", "hits": hits})
}

func (s *Server) runGit(subDir string, args ...string) (string, error) {
	dir := s.root
	if subDir != "" {
		safe, err := s.safePath(subDir)
		if err != nil {
			return "", err
		}
		dir = safe
	}
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	return string(out), err
}

func (s *Server) handleGitStatus(w http.ResponseWriter, r *http.Request) {
	if _, err := exec.LookPath("git"); err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"isRepo": false, "error": "git not installed on server"})
		return
	}
	branchOut, err := s.runGit("", "rev-parse", "--abbrev-ref", "HEAD")
	if err != nil {
		symOut, symErr := s.runGit("", "symbolic-ref", "--short", "HEAD")
		if symErr != nil {
			writeJSON(w, http.StatusOK, map[string]any{"isRepo": false, "branch": "", "files": []GitFile{}})
			return
		}
		branchOut = symOut
	}
	statusOut, err := s.runGit("", "status", "--porcelain")
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	files := []GitFile{}
	for _, line := range strings.Split(statusOut, "\n") {
		if len(line) < 4 {
			continue
		}
		x := line[0]
		y := line[1]
		p := strings.TrimSpace(line[3:])
		if strings.Contains(p, " -> ") {
			parts := strings.Split(p, " -> ")
			p = parts[len(parts)-1]
		}
		if x == '?' && y == '?' {
			files = append(files, GitFile{Path: p, Status: "U", Staged: false})
			continue
		}
		if x != ' ' {
			files = append(files, GitFile{Path: p, Status: string(x), Staged: true})
		}
		if y != ' ' {
			files = append(files, GitFile{Path: p, Status: string(y), Staged: false})
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"isRepo": true,
		"branch": strings.TrimSpace(branchOut),
		"files":  files,
	})
}

func (s *Server) handleGitDiff(w http.ResponseWriter, r *http.Request) {
	rel := r.URL.Query().Get("path")
	staged := r.URL.Query().Get("staged") == "1"
	args := []string{"diff"}
	if staged {
		args = append(args, "--cached")
	}
	if rel != "" {
		args = append(args, "--", rel)
	}
	out, err := s.runGit("", args...)
	if err != nil && out == "" {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"diff": out})
}

func (s *Server) handleGitStage(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	target := body.Path
	if target == "" {
		target = "-A"
	}
	out, err := s.runGit("", "add", target)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": strings.TrimSpace(out)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleGitUnstage(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Path string `json:"path"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	args := []string{"reset", "HEAD"}
	if body.Path != "" {
		args = append(args, "--", body.Path)
	}
	out, err := s.runGit("", args...)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": strings.TrimSpace(out)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleGitCommit(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Message string `json:"message"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || strings.TrimSpace(body.Message) == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "commit message required"})
		return
	}
	out, err := s.runGit("", "commit", "-m", body.Message)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": strings.TrimSpace(out)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": strings.TrimSpace(out)})
}

func (s *Server) handleGitPush(w http.ResponseWriter, r *http.Request) {
	out, err := s.runGit("", "push")
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": strings.TrimSpace(out)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": strings.TrimSpace(out)})
}

func (s *Server) handleGitPull(w http.ResponseWriter, r *http.Request) {
	out, err := s.runGit("", "pull")
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": strings.TrimSpace(out)})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": strings.TrimSpace(out)})
}

func pickShell() string {
	if sh := os.Getenv("SHELL"); sh != "" {
		if _, err := os.Stat(sh); err == nil {
			return sh
		}
	}
	for _, candidate := range []string{"/bin/bash", "/usr/bin/bash", "/bin/sh"} {
		if _, err := os.Stat(candidate); err == nil {
			return candidate
		}
	}
	return "sh"
}

func (s *Server) handleTerminalWS(w http.ResponseWriter, r *http.Request) {
	conn, err := s.upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer conn.Close()

	cwd := s.root
	if rel := r.URL.Query().Get("cwd"); rel != "" {
		if safe, err := s.safePath(rel); err == nil {
			if info, err := os.Stat(safe); err == nil && info.IsDir() {
				cwd = safe
			}
		}
	}
	cols := uint16(80)
	rows := uint16(24)
	if c, err := strconv.Atoi(r.URL.Query().Get("cols")); err == nil && c >= 10 && c <= 500 {
		cols = uint16(c)
	}
	if rw, err := strconv.Atoi(r.URL.Query().Get("rows")); err == nil && rw >= 4 && rw <= 200 {
		rows = uint16(rw)
	}

	shell := pickShell()
	cmd := exec.Command(shell)
	cmd.Dir = cwd
	cmd.Env = append(os.Environ(), "TERM=xterm-256color", "COLORTERM=truecolor")

	ptmx, err := pty.StartWithSize(cmd, &pty.Winsize{Cols: cols, Rows: rows})
	if err != nil {
		_ = conn.WriteMessage(websocket.TextMessage, []byte("\r\nFailed to start PTY: "+err.Error()+"\r\n"))
		return
	}
	defer func() {
		_ = ptmx.Close()
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
			_, _ = cmd.Process.Wait()
		}
	}()

	var writeMu sync.Mutex
	done := make(chan struct{})

	// PTY -> WebSocket
	go func() {
		defer close(done)
		buf := make([]byte, 8192)
		for {
			n, err := ptmx.Read(buf)
			if n > 0 {
				writeMu.Lock()
				werr := conn.WriteMessage(websocket.BinaryMessage, buf[:n])
				writeMu.Unlock()
				if werr != nil {
					return
				}
			}
			if err != nil {
				return
			}
		}
	}()

	// WebSocket -> PTY
	go func() {
		for {
			msgType, data, err := conn.ReadMessage()
			if err != nil {
				_ = ptmx.Close()
				return
			}
			if msgType == websocket.TextMessage && len(data) > 0 && data[0] == '{' {
				var resize WSResizeMsg
				if json.Unmarshal(data, &resize) == nil && resize.Type == "resize" && resize.Cols > 0 && resize.Rows > 0 {
					_ = pty.Setsize(ptmx, &pty.Winsize{Cols: resize.Cols, Rows: resize.Rows})
					continue
				}
			}
			if _, err := ptmx.Write(data); err != nil {
				return
			}
		}
	}()

	<-done
}

func (s *Server) handlePreviewProxy(w http.ResponseWriter, r *http.Request) {
	// URL shape: /preview/<port>/<rest...>
	trimmed := strings.TrimPrefix(r.URL.Path, "/preview/")
	parts := strings.SplitN(trimmed, "/", 2)
	if len(parts) == 0 || parts[0] == "" {
		http.Error(w, "port required", http.StatusBadRequest)
		return
	}
	port, err := strconv.Atoi(parts[0])
	if err != nil || port < 1 || port > 65535 {
		http.Error(w, "invalid port", http.StatusBadRequest)
		return
	}

	tok := s.extractToken(r)
	if !s.tokenValid(tok) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	// Persist cookie for iframe sub-assets (JS/CSS/images)
	sameSite := http.SameSiteLaxMode
	if r.TLS != nil {
		sameSite = http.SameSiteNoneMode
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "codetab_token",
		Value:    s.token,
		Path:     "/preview/" + parts[0],
		HttpOnly: true,
		SameSite: sameSite,
		Secure:   r.TLS != nil,
	})

	subPath := "/"
	if len(parts) == 2 {
		subPath = "/" + parts[1]
	}
	target, _ := url.Parse(fmt.Sprintf("http://127.0.0.1:%d", port))
	proxy := httputil.NewSingleHostReverseProxy(target)
	proxy.ErrorHandler = func(rw http.ResponseWriter, req *http.Request, e error) {
		rw.Header().Set("Content-Type", "text/html; charset=utf-8")
		rw.WriteHeader(http.StatusBadGateway)
		fmt.Fprintf(rw, `<html><body style="font-family:system-ui;padding:24px;background:#181818;color:#d4d4d4;"><h3>Nothing running on server port %d</h3><p style="color:#9da0a6;">Start a dev server in the Terminal (e.g. <code>npm run dev -- --port %d</code>) and tap Refresh.</p></body></html>`, port, port)
	}

	q := r.URL.Query()
	q.Del("token")
	r.URL.Path = subPath
	r.URL.RawQuery = q.Encode()
	r.Host = target.Host
	proxy.ServeHTTP(w, r)
}
