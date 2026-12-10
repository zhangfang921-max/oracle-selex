"""
ViennaRNA RNAfold Microservice
Provides RNA secondary structure prediction with G-Quadruplex support
using the ViennaRNA package (locally installed).
"""

from http.server import HTTPServer, BaseHTTPRequestHandler
import json
import RNA
import sys

PORT = 4001

class RNAFoldHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/health':
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(json.dumps({
                'status': 'ok',
                'engine': 'ViennaRNA',
                'version': RNA.__version__ if hasattr(RNA, '__version__') else '2.7.x'
            }).encode())
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path in ('/fold', '/fold-delta'):
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length)
            try:
                data = json.loads(body)
                sequences = data.get('sequences', [])
                if self.path == '/fold-delta':
                    dna = data.get('dna', False)
                    results = [fold_sequence_delta(seq, dna) for seq in sequences]
                else:
                    gquad = data.get('gquad', True)
                    dna = data.get('dna', False)
                    results = [fold_sequence(seq, gquad, dna) for seq in sequences]

                self.send_response(200)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'success': True, 'data': results}).encode())
            except Exception as e:
                self.send_response(500)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps({'success': False, 'message': str(e)}).encode())
        else:
            self.send_response(404)
            self.end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Content-Type', 'text/plain')
        self.end_headers()

    def log_message(self, format, *args):
        # Suppress default logging
        pass


def fold_sequence(sequence: str, gquad: bool = True, dna: bool = False) -> dict:
    """Fold a single RNA sequence using ViennaRNA with optional G-Quadruplex."""
    # Clean sequence: uppercase, T->U
    seq = sequence.upper().replace('T', 'U')
    # Remove non-RNA characters
    seq = ''.join(c for c in seq if c in 'ACGURNYWSMKHBVD')

    if len(seq) == 0:
        return {
            'sequence': sequence,
            'dotBracket': '',
            'mfe': 0.0,
            'numBasePairs': 0,
            'hasGQuad': False,
            'gquadEnabled': gquad,
            'engine': 'ViennaRNA',
        }

    # Cap at 10000 nt for safety
    if len(seq) > 10000:
        seq = seq[:10000]

    # Set model details
    if dna:
        RNA.params_load_DNA_Mathews2004()
    else:
        RNA.params_load_RNA_Turner2004()
    md = RNA.md()
    md.gquad = 1 if gquad else 0

    # Create fold compound and compute MFE
    fc = RNA.fold_compound(seq, md)
    (structure, mfe) = fc.mfe()

    # Count base pairs and G-quadruplex markers
    num_bp = structure.count('(')
    has_gquad = '+' in structure

    return {
        'sequence': sequence,
        'rnaSequence': seq,
        'dotBracket': structure,
        'mfe': round(mfe, 2),
        'numBasePairs': num_bp,
        'hasGQuad': has_gquad,
        'gquadEnabled': gquad,
        'length': len(seq),
        'engine': 'ViennaRNA',
    }


def fold_sequence_delta(sequence: str, dna: bool = False) -> dict:
    """Fold a sequence twice (with and without G-quadruplex) and return ΔMFE."""
    seq = sequence.upper()
    seq = ''.join(c for c in seq if c in 'ACGUTN')

    empty = {
        'sequence': sequence,
        'dna': dna,
        'mfeWithG4': 0.0,
        'mfeWithoutG4': 0.0,
        'deltaMFE': 0.0,
        'isG4': False,
        'structWithG4': '',
        'structWithoutG4': '',
        'engine': 'ViennaRNA',
    }
    if len(seq) == 0:
        return empty

    if len(seq) > 10000:
        seq = seq[:10000]

    # Energy parameters: DNA (Mathews 2004) or RNA (Turner 2004)
    if dna:
        RNA.params_load_DNA_Mathews2004()
    else:
        RNA.params_load_RNA_Turner2004()

    # Fold WITH G-quadruplex
    md1 = RNA.md()
    md1.gquad = 1
    fc1 = RNA.fold_compound(seq, md1)
    (s1, mfe1) = fc1.mfe()

    # Fold WITHOUT G-quadruplex
    md0 = RNA.md()
    md0.gquad = 0
    fc0 = RNA.fold_compound(seq, md0)
    (s0, mfe0) = fc0.mfe()

    delta = mfe1 - mfe0
    return {
        'sequence': sequence,
        'dna': dna,
        'mfeWithG4': round(mfe1, 2),
        'mfeWithoutG4': round(mfe0, 2),
        'deltaMFE': round(delta, 2),
        'isG4': delta < 0,
        'structWithG4': s1,
        'structWithoutG4': s0,
        'engine': 'ViennaRNA (DNA Mathews 2004)' if dna else 'ViennaRNA (RNA Turner 2004)',
    }


if __name__ == '__main__':
    server = HTTPServer(('127.0.0.1', PORT), RNAFoldHandler)
    print(f'ViennaRNA RNAfold service running on port {PORT}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        server.shutdown()
        sys.exit(0)
