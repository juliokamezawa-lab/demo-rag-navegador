"""Ingestao da demo de RAG: PDF -> texto por pagina -> limpeza -> chunking -> indice JSON.

Uso: python ingest.py [livros.json]
Entrada: livros.json com a lista de PDFs (copie livros.example.json).
Saida: public/index.json (so trechos curtos, no maximo SHARE do texto de cada PDF).
"""
import json
import re
import sys
from collections import Counter
from pathlib import Path

from pypdf import PdfReader

AQUI = Path(__file__).parent
OUT = AQUI / "public" / "index.json"


def carregar_livros(arquivo: Path):
    """[{"id": "...", "titulo": "...", "pdf": "caminho/do.pdf"}, ...] -> [(id, titulo, Path)]"""
    itens = json.loads(arquivo.read_text(encoding="utf-8"))
    return [(x["id"], x["titulo"], (arquivo.parent / x["pdf"]).resolve()) for x in itens]


CHUNK = 650        # tamanho alvo do trecho (caracteres)
OVERLAP = 120      # sobreposicao entre trechos vizinhos
EXCERPT = 330      # quanto de cada trecho vai para o indice publico
SHARE = 0.30       # teto: no maximo 30% do texto de cada livro no indice

SPACED = re.compile(r"(?:(?<=^)|(?<=\s))((?:\S ){2,}\S)(?=\s|$)")
ARTIFACT = re.compile(r"^(Q[A-Z]{3}\d+\S*|Feito|_+.*)$")
NUM = re.compile(r"^\d{1,3}$")


def despace(line: str) -> str:
    """'H Á B I T O  0 1' -> 'HÁBITO 01' (titulos com letter-spacing)."""
    if re.fullmatch(r"(?:\S {1,2})+\S", line) and line.count("  ") >= 0 and len(line) > 3:
        words = re.split(r" {2,}", line)
        if all(re.fullmatch(r"(?:\S ?)+", w) for w in words):
            return " ".join(w.replace(" ", "") for w in words)
    return line


def clean_page(raw: str) -> list[str]:
    lines = []
    for ln in raw.replace("\u00ad", "").splitlines():
        ln = despace(ln.strip())
        if not ln or ARTIFACT.match(ln):
            continue
        lines.append(ln)
    return lines


def is_label(line: str) -> bool:
    """Rotulos de layout em caixa alta: 'DIA 2 DE 30 · LIÇÃO DO DIA', 'EXERCÍCIO DO DIA'."""
    letters = [c for c in line if c.isalpha()]
    return bool(letters) and line == line.upper()


def refine(body: list[str], section: str) -> list[str]:
    out, prev_quote = [], False
    for ln in body:
        if is_label(ln):
            if prev_quote:   # atribuicao da citacao: 'MARCO AURÉLIO, MEDITAÇÕES 2.1'
                out[-1] = out[-1] + " (" + ln.title().replace(" Da ", " da ").replace(" De ", " de ").replace(" A ", " a ") + ")"
            prev_quote = False
            continue
        if ln == section:
            continue
        ln = re.sub(r"^(A ideia|Por que funciona)\.\s*", "", ln)
        out.append(ln)
        prev_quote = ln.endswith("”")
    return out


def join_lines(lines: list[str]) -> str:
    text = ""
    for ln in lines:
        if text.endswith("-") and ln[:1].islower():
            text = text[:-1] + ln          # hifenizacao de fim de linha
        else:
            text = (text + " " + ln) if text else ln
    text = re.sub(r"(?:\w ){3,}\w", lambda m: m.group(0).replace(" ", ""), text)
    return re.sub(r"\s+", " ", text).strip()


def chunk(text: str) -> list[str]:
    if len(text) <= CHUNK:
        return [text]
    sents = re.split(r"(?<=[.!?”\"])\s+", text)
    out, cur = [], ""
    for s in sents:
        if cur and len(cur) + len(s) + 1 > CHUNK:
            out.append(cur)
            cur = cur[-OVERLAP:].split(" ", 1)[-1] + " " + s   # sobreposicao
        else:
            cur = (cur + " " + s).strip()
    if cur:
        out.append(cur)
    return out


def excerpt(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[:limit]
    m = max(cut.rfind(". "), cut.rfind("” "), cut.rfind("? "))
    return (cut[: m + 1] if m > limit * 0.5 else cut.rsplit(" ", 1)[0]) + " […]"


def main():
    docs, stats = [], []
    livros = Path(sys.argv[1]) if len(sys.argv) > 1 else AQUI / "livros.json"
    for book_id, title, path in carregar_livros(livros):
        reader = PdfReader(str(path))
        pages = [clean_page(p.extract_text() or "") for p in reader.pages]
        # linhas repetidas em muitas paginas = cabecalho/modelo, nao conteudo
        freq = Counter(l for p in pages for l in set(p))
        boiler = {l for l, c in freq.items() if c >= max(4, len(pages) * 0.25)}
        total = sum(len(join_lines(p)) for p in pages)
        content_pages = sum(1 for p in pages if len(join_lines([l for l in p if l not in boiler])) >= 80)
        budget, used, section = total * SHARE, 0, title
        per_chunk = min(EXCERPT, int(budget / max(content_pages, 1)))
        for n, lines in enumerate(pages, start=1):
            body = [l for l in lines if l not in boiler and not NUM.match(l)]
            # titulo da secao: linha logo apos um marcador "01".."30" ou "PARTE 1 · DIA 3"
            for i, l in enumerate(lines[:-1]):
                if re.fullmatch(r"\d{2}", l) or re.match(r"(PARTE|DIA|HÁBITO)\b.*·", l):
                    nxt = lines[i + 1]
                    if not re.match(r"(PARTE|DIA|“)", nxt) and 3 < len(nxt) < 60:
                        section = nxt
            text = join_lines(refine(body, section))
            if len(text) < 80:
                continue
            chunks = chunk(text)
            # pagina com 2+ trechos: o publico leva o de maior "densidade" (o 1o costuma ter a citacao)
            for j, ch in enumerate(chunks[:1]):
                ex = excerpt(ch, per_chunk)
                if used + len(ex) > budget:
                    break
                used += len(ex)
                docs.append({
                    "id": f"{book_id}-p{n}-{j}",
                    "book": title,
                    "page": n,
                    "section": section,
                    "text": ex,
                })
        stats.append((title, len(reader.pages), total, used))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({"docs": docs}, ensure_ascii=False), encoding="utf-8")
    for t, p, tot, u in stats:
        print(f"{t}: {p} paginas, {tot} chars, indice {u} chars ({u / tot:.0%})")
    print(f"{len(docs)} trechos -> {OUT}")


if __name__ == "__main__":
    main()
