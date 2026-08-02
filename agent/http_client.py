"""
Tiny HTTPS client used only by agent.ps1, run via the bundled portable Python
(see README). Exists because old Windows can't always negotiate a modern TLS
connection through its own network stack (Schannel) - Python's official
Windows builds bundle their own OpenSSL, so this works regardless of what the
OS itself supports.

Usage: python http_client.py METHOD URL AGENT_TOKEN OUT_FILE [BODY_FILE]
Writes the response body to OUT_FILE. Exit code 0 on any 2xx response,
non-zero otherwise (with a short reason on stderr).
"""

import sys
import urllib.request
import urllib.error


def main():
    method, url, token, out_file = sys.argv[1:5]
    body_file = sys.argv[5] if len(sys.argv) > 5 else None

    headers = {'x-agent-token': token}
    data = None
    if body_file:
        with open(body_file, 'rb') as f:
            data = f.read()
        headers['Content-Type'] = 'application/json'

    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = response.read()
    except urllib.error.HTTPError as e:
        sys.stderr.write('HTTP %d' % e.code)
        sys.exit(1)
    except Exception as e:
        sys.stderr.write(str(e))
        sys.exit(1)

    with open(out_file, 'wb') as f:
        f.write(body)


if __name__ == '__main__':
    main()
