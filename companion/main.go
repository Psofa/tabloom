package main

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

const name = "local.tabloom.bridge"
const address = "127.0.0.1:17863"
const maxInput = 8 << 20

var idPattern = regexp.MustCompile("^[a-p]{32}$")

type Query struct {
	Name  string `json:"name"`
	Input string `json:"input"`
}
type Message struct {
	ID string `json:"id"`
	Query
}
type Answer struct {
	Code      string           `json:"code,omitempty"`
	Domain    string           `json:"domain,omitempty"`
	LoginURL  string           `json:"loginUrl,omitempty"`
	ID        string           `json:"id"`
	Data      []map[string]any `json:"data,omitempty"`
	Error     string           `json:"error,omitempty"`
	Truncated bool             `json:"truncated"`
}

func root() string {
	home, err := os.UserHomeDir()
	if err != nil {
		panic(err)
	}
	return filepath.Join(home, ".tabloom")
}
func random() string {
	var buf [32]byte
	if _, e := rand.Read(buf[:]); e != nil {
		panic(e)
	}
	return hex.EncodeToString(buf[:])
}
func register(id string, remove bool) error {
	if !idPattern.MatchString(id) {
		return errors.New("expected the 32-letter Chrome extension ID")
	}
	home, _ := os.UserHomeDir()
	var base string
	switch runtime.GOOS {
	case "darwin":
		base = filepath.Join(home, "Library/Application Support/Google/Chrome/NativeMessagingHosts")
	case "linux":
		base = filepath.Join(home, ".config/google-chrome/NativeMessagingHosts")
	case "windows":
		base = root()
	default:
		return errors.New("unsupported OS")
	}
	path := filepath.Join(base, name+".json")
	key := "HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\" + name
	if remove {
		if runtime.GOOS == "windows" {
			if err := exec.Command("reg", "delete", key, "/f").Run(); err != nil {
				return err
			}
		}
		return os.Remove(path)
	}
	if err := os.MkdirAll(base, 0700); err != nil {
		return err
	}
	bin, err := os.Executable()
	if err != nil {
		return err
	}
	data, _ := json.MarshalIndent(map[string]any{"name": name, "description": "Tabloom local JSON queries", "path": bin, "type": "stdio", "allowed_origins": []string{"chrome-extension://" + id + "/"}}, "", "  ")
	if err = os.WriteFile(path, data, 0600); err != nil {
		return err
	}
	if runtime.GOOS == "windows" {
		return exec.Command("reg", "add", key, "/ve", "/t", "REG_SZ", "/d", path, "/f").Run()
	}
	return nil
}
func frame(w io.Writer, v any) error {
	buf, e := json.Marshal(v)
	if e != nil {
		return e
	}
	if e = binary.Write(w, binary.NativeEndian, uint32(len(buf))); e != nil {
		return e
	}
	_, e = w.Write(buf)
	return e
}
func receive(r io.Reader, ch chan<- Answer) {
	defer close(ch)
	for {
		var n uint32
		if binary.Read(r, binary.NativeEndian, &n) != nil || n == 0 || n > 500000 {
			return
		}
		data := make([]byte, n)
		if _, e := io.ReadFull(r, data); e != nil {
			return
		}
		var a Answer
		if json.Unmarshal(data, &a) != nil {
			return
		}
		ch <- a
	}
}
func handler(token string, out io.Writer, replies <-chan Answer) http.Handler {
	lock := make(chan bool, 1)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		if r.Host != address || r.Method != "POST" || r.URL.RequestURI() != "/query" || r.Header.Get("Origin") != "" || r.Header.Get("Sec-Fetch-Site") != "" || r.Header.Get("Content-Type") != "application/json" || subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) != 1 {
			http.Error(w, "forbidden", 403)
			return
		}
		var q Query
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 2*maxInput+1024))
		d.DisallowUnknownFields()
		if d.Decode(&q) != nil || d.Decode(new(any)) != io.EOF || q.Name == "" || len(q.Name) > 40 || len(q.Input) > maxInput {
			http.Error(w, "invalid query", 400)
			return
		}
		select {
		case lock <- true:
			defer func() { <-lock }()
		default:
			http.Error(w, "busy", 429)
			return
		}
		id := random()
		if frame(out, Message{id, q}) != nil {
			http.Error(w, "disconnected", 503)
			return
		}
		t := time.NewTimer(40 * time.Second)
		defer t.Stop()
		for {
			select {
			case a, ok := <-replies:
				if !ok {
					http.Error(w, "disconnected", 503)
					return
				}
				if a.ID != id {
					continue
				}
				w.Header().Set("Content-Type", "application/json")
				if a.Error != "" {
					w.WriteHeader(422)
					detail := map[string]string{"error": a.Error}
					if a.Code == "AUTH_REQUIRED" && a.Domain != "" {
						detail["code"] = a.Code
						detail["domain"] = a.Domain
						detail["loginUrl"] = a.LoginURL
					}
					json.NewEncoder(w).Encode(detail)
					return
				}
				if a.Data == nil {
					a.Data = []map[string]any{}
				}
				json.NewEncoder(w).Encode(map[string]any{"data": a.Data, "truncated": a.Truncated})
				return
			case <-t.C:
				http.Error(w, "timeout", 504)
				return
			case <-r.Context().Done():
				return
			}
		}
	})
}
func serve() error {
	ln, e := net.Listen("tcp4", address)
	if e != nil {
		return e
	}
	defer ln.Close()
	if e = os.MkdirAll(root(), 0700); e != nil {
		return e
	}
	token := random()
	path := filepath.Join(root(), "session")
	os.Remove(path)
	f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if e != nil {
		return e
	}
	defer os.Remove(path)
	_, e = f.WriteString(token)
	f.Close()
	if e != nil {
		return e
	}
	ch := make(chan Answer, 8)
	done := make(chan bool)
	go func() { receive(os.Stdin, ch); close(done) }()
	server := http.Server{Handler: handler(token, os.Stdout, ch), ReadTimeout: 4 * time.Second, WriteTimeout: 45 * time.Second, IdleTimeout: 5 * time.Second, MaxHeaderBytes: 4096}
	if e = frame(os.Stdout, map[string]bool{"ready": true}); e != nil {
		return e
	}
	go func() { <-done; server.Close() }()
	return server.Serve(ln)
}
func query(q Query) error {
	token, e := os.ReadFile(filepath.Join(root(), "session"))
	if e != nil {
		return errors.New("open Tabloom and connect a tab first")
	}
	data, _ := json.Marshal(q)
	req, _ := http.NewRequest("POST", "http://"+address+"/query", bytes.NewReader(data))
	req.Header.Set("Authorization", "Bearer "+string(token))
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 44 * time.Second, Transport: &http.Transport{}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusUnprocessableEntity {
		// Keep stderr a single JSON document for callers that parse rule failures.
		body, err := io.ReadAll(io.LimitReader(res.Body, 500000))
		if err != nil {
			return err
		}
		return errors.New(strings.TrimSpace(string(body)))
	}
	if res.StatusCode != 200 {
		io.Copy(os.Stderr, res.Body)
		return errors.New(res.Status)
	}
	_, e = io.Copy(os.Stdout, res.Body)
	return e
}
func run(args []string) error {
	if len(args) > 0 && strings.HasPrefix(args[0], "chrome-extension://") && idPattern.MatchString(strings.TrimSuffix(strings.TrimPrefix(args[0], "chrome-extension://"), "/")) {
		return serve()
	}
	if len(args) == 2 && (args[0] == "install" || args[0] == "uninstall") {
		return register(args[1], args[0] == "uninstall")
	}
	if len(args) == 2 && args[0] == "call" {
		input, err := io.ReadAll(io.LimitReader(os.Stdin, maxInput+1))
		if err != nil || len(input) > maxInput || !json.Valid(input) {
			return errors.New("invalid JSON or input exceeds 8 MiB")
		}
		return query(Query{Name: args[1], Input: string(input)})
	}
	if len(args) >= 2 && len(args) <= 3 && args[0] == "query" {
		q := Query{Name: args[1]}
		if len(args) == 3 {
			q.Input = args[2]
		}
		return query(q)
	}
	return errors.New("usage: tabloom install|uninstall EXTENSION_ID  or  tabloom query NAME [INPUT]  or  tabloom call NAME < input.json")
}
func main() {
	if e := run(os.Args[1:]); e != nil && !errors.Is(e, http.ErrServerClosed) {
		fmt.Fprintln(os.Stderr, e)
		os.Exit(1)
	}
}
