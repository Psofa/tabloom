package main

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"io"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLocalOnly(t *testing.T) {
	for _, c := range []struct {
		host, origin, key, body string
		code                    int
	}{
		{"elsewhere", "", "abc", "{}", 403}, {address, "https://example.org", "abc", "{}", 403}, {address, "", "xyz", "{}", 403}, {address, "", "abc", `{"name":"plans","url":"https://example.org"}`, 400}, {address, "", "abc", `{"name":"plans","input":"DEMO-1"}`, 200},
	} {
		in, out := io.Pipe()
		answers := make(chan Answer, 1)
		go func() {
			var n uint32
			if binary.Read(in, binary.NativeEndian, &n) != nil {
				return
			}
			data := make([]byte, n)
			io.ReadFull(in, data)
			var m Message
			json.Unmarshal(data, &m)
			answers <- Answer{ID: m.ID, Data: []map[string]any{{"title": "demo"}}}
		}()
		req := httptest.NewRequest("POST", "/query", strings.NewReader(c.body))
		req.Host = c.host
		req.Header.Set("Authorization", "Bearer "+c.key)
		req.Header.Set("Origin", c.origin)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		handler("abc", out, answers).ServeHTTP(w, req)
		out.Close()
		if w.Code != c.code || c.code == 200 && !bytes.Contains(w.Body.Bytes(), []byte("demo")) {
			t.Fatal(w.Code)
		}
	}
}
