"""Parse db/schema.sql (T-SQL) into a simple model: tables, columns, keys, foreign keys."""
import pathlib
import re

SQL = pathlib.Path(__file__).resolve().parent / "schema.sql"


def strip_comments(sql):
    sql = re.sub(r"/\*.*?\*/", "", sql, flags=re.S)
    return re.sub(r"--[^\n]*", "", sql)


def split_top(body):
    """Split a CREATE TABLE body on commas that are not inside parentheses."""
    parts, depth, cur = [], 0, ""
    for ch in body:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(cur.strip()); cur = ""
        else:
            cur += ch
    if cur.strip():
        parts.append(cur.strip())
    return parts


def parse(path=SQL):
    raw = path.read_text(encoding="utf-8")
    # table comments: the /* ... */ block directly above CREATE TABLE
    notes = {}
    for m in re.finditer(r"/\*([^*]*(?:\*(?!/)[^*]*)*)\*/\s*CREATE TABLE (\w+\.\w+)", raw):
        txt = " ".join(l.strip() for l in m.group(1).splitlines() if l.strip() and not set(l.strip()) <= set("=-"))
        txt = re.sub(r"^\d+[a-z]?\.\s+[A-Z0-9 &/()\-]+?(?=\s{1}[A-Z][a-z]|$)", "", txt).strip()  # drop "4. TAX LOTS (parcels)" style headings
        notes[m.group(2)] = txt
    sql = strip_comments(raw)
    tables, fks = {}, []
    for m in re.finditer(r"CREATE TABLE (\w+)\.(\w+)\s*\((.*?)\);", sql, flags=re.S):
        schema, name, body = m.group(1), m.group(2), m.group(3)
        full = f"{schema}.{name}"
        cols, pk = [], []
        for part in split_top(body):
            p = " ".join(part.split())
            up = p.upper()
            if up.startswith("CONSTRAINT"):
                mm = re.search(r"PRIMARY KEY \(([^)]*)\)", p)
                if mm:
                    pk += [c.strip() for c in mm.group(1).split(",")]
                mm = re.search(r"UNIQUE \(([^)]*)\)", p)
                if mm and "," in mm.group(1):
                    pass
                continue
            mm = re.match(r"(\w+)\s+([A-Z]+(?:\([^)]*\))?)", p)
            if not mm:
                continue
            col = {"name": mm.group(1), "type": mm.group(2), "pk": "PRIMARY KEY" in up,
                   "nullable": "NOT NULL" not in up, "unique": bool(re.search(r"\bUNIQUE\b", up)), "fk": None}
            ref = re.search(r"REFERENCES (\w+\.\w+)\((\w+)\)", p)
            if ref:
                col["fk"] = ref.group(1)
                fks.append({"from": full, "col": col["name"], "to": ref.group(1), "toCol": ref.group(2)})
            if col["pk"]:
                pk.append(col["name"])
            cols.append(col)
        for c in cols:
            if c["name"] in pk:
                c["pk"] = True
        tables[full] = {"name": full, "schema": schema, "table": name, "columns": cols, "note": notes.get(full, "")}
    # ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY (col) REFERENCES t(col)
    for m in re.finditer(r"ALTER TABLE (\w+\.\w+) ADD CONSTRAINT \w+ FOREIGN KEY \((\w+)\) REFERENCES (\w+\.\w+)\((\w+)\)", sql):
        fks.append({"from": m.group(1), "col": m.group(2), "to": m.group(3), "toCol": m.group(4)})
        for c in tables[m.group(1)]["columns"]:
            if c["name"] == m.group(2):
                c["fk"] = m.group(3)
    for m in re.finditer(r"CREATE UNIQUE INDEX \w+ ON (\w+\.\w+)\(([^)]*)\)", sql):
        cols = [c.strip() for c in m.group(2).split(",")]
        if len(cols) == 1:
            for c in tables[m.group(1)]["columns"]:
                if c["name"] == cols[0]:
                    c["unique"] = True
    views = re.findall(r"CREATE OR ALTER (VIEW|FUNCTION|TRIGGER) (\w+\.\w+)", sql)
    return {"tables": list(tables.values()), "fks": fks, "objects": [{"kind": k, "name": n} for k, n in views]}


if __name__ == "__main__":
    m = parse()
    print(len(m["tables"]), "tables", len(m["fks"]), "foreign keys", len(m["objects"]), "views/functions/triggers")
    for t in m["tables"]:
        print(f'{t["name"]:42} cols={len(t["columns"]):2} pk={[c["name"] for c in t["columns"] if c["pk"]]}')
