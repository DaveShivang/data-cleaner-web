from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
import pandas as pd
import numpy as np
import json
import os
import io
import base64
import re

app = Flask(__name__, static_folder="static", template_folder="static")
CORS(app)

# ──────────────────────────────────────────────────────────────────
# In-memory session state
# ──────────────────────────────────────────────────────────────────
df_store = {"df": pd.DataFrame()}
history_store = {"history": [], "redo": []}
MAX_HISTORY = 30

def get_df():
    return df_store["df"]

def set_df(new_df, save_history=True):
    if save_history and not df_store["df"].empty:
        history_store["history"].append(df_store["df"].copy())
        if len(history_store["history"]) > MAX_HISTORY:
            history_store["history"].pop(0)
        history_store["redo"].clear()
    df_store["df"] = new_df

def df_to_json_safe(df, max_rows=200, page=0, page_size=100):
    start = page * page_size
    end = min(start + page_size, len(df))
    slice_df = df.iloc[start:end].copy()
    # Replace NaN/Inf with None for JSON serialisation
    slice_df = slice_df.where(pd.notnull(slice_df), other=None)
    rows = []
    for _, row in slice_df.iterrows():
        r = {}
        for col in slice_df.columns:
            v = row[col]
            if v is None or (isinstance(v, float) and (np.isnan(v) or np.isinf(v))):
                r[col] = None
            else:
                r[col] = v
        rows.append(r)
    return rows

# ──────────────────────────────────────────────────────────────────
# Routes – serve frontend
# ──────────────────────────────────────────────────────────────────
@app.route("/")
def index():
    return send_from_directory("static", "index.html")

@app.route("/style.css")
def serve_css():
    return send_from_directory("static", "style.css")

@app.route("/app.js")
def serve_js():
    return send_from_directory("static", "app.js")

# ──────────────────────────────────────────────────────────────────
# API – Upload
# ──────────────────────────────────────────────────────────────────
@app.route("/api/upload", methods=["POST"])
def upload():
    if "file" not in request.files:
        return jsonify({"error": "No file provided"}), 400
    f = request.files["file"]
    try:
        if f.filename.endswith(".csv"):
            df = pd.read_csv(f)
        elif f.filename.endswith((".xlsx", ".xls")):
            df = pd.read_excel(f)
        else:
            return jsonify({"error": "Only CSV / Excel files supported"}), 400

        history_store["history"].clear()
        history_store["redo"].clear()
        df_store["df"] = df
        return jsonify(get_meta())
    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ──────────────────────────────────────────────────────────────────
# API – Meta info
# ──────────────────────────────────────────────────────────────────
def get_meta():
    df = get_df()
    if df.empty:
        return {"rows": 0, "cols": 0, "columns": [], "memory": "0 KB",
                "history": 0, "redo": 0, "dtypes": {}, "nulls": {}, "uniques": {}}
    dtypes = {c: str(df[c].dtype) for c in df.columns}
    nulls  = {c: int(df[c].isnull().sum()) for c in df.columns}
    pct    = {c: round(df[c].isnull().mean()*100, 1) for c in df.columns}
    uniq   = {c: int(df[c].nunique()) for c in df.columns}
    mem    = df.memory_usage(deep=True).sum()
    mem_str = f"{mem/1024:.1f} KB" if mem < 1024*1024 else f"{mem/1024/1024:.2f} MB"
    num_cols = list(df.select_dtypes(include=[np.number]).columns)
    return {
        "rows": len(df),
        "cols": len(df.columns),
        "columns": list(df.columns),
        "num_columns": num_cols,
        "memory": mem_str,
        "history": len(history_store["history"]),
        "redo": len(history_store["redo"]),
        "dtypes": dtypes,
        "nulls": nulls,
        "null_pct": pct,
        "uniques": uniq,
        "duplicates": int(df.duplicated().sum()),
    }

@app.route("/api/meta")
def meta():
    return jsonify(get_meta())

# ──────────────────────────────────────────────────────────────────
# API – Data (paginated)
# ──────────────────────────────────────────────────────────────────
@app.route("/api/data")
def data():
    df = get_df()
    if df.empty:
        return jsonify({"rows": [], "total": 0, "page": 0, "page_size": 100})
    page = int(request.args.get("page", 0))
    page_size = int(request.args.get("page_size", 100))
    rows = df_to_json_safe(df, page=page, page_size=page_size)
    return jsonify({"rows": rows, "total": len(df), "page": page, "page_size": page_size})

# ──────────────────────────────────────────────────────────────────
# API – Clean
# ──────────────────────────────────────────────────────────────────
@app.route("/api/clean", methods=["POST"])
def clean():
    df = get_df()
    if df.empty:
        return jsonify({"error": "No data loaded"}), 400

    body = request.get_json()
    op   = body.get("op", "")
    col  = body.get("col", "")
    extra = body.get("extra", {})

    try:
        new_df = df.copy()

        # ── Global ops (no column needed) ──────────────────────────
        if op == "remove_all_duplicates":
            new_df = new_df.drop_duplicates()

        elif op == "drop_all_nulls":
            new_df = new_df.dropna()

        elif op == "reset_index":
            new_df = new_df.reset_index(drop=True)

        # ── Column-level ops ───────────────────────────────────────
        elif op == "remove_duplicates":
            new_df = new_df.drop_duplicates(subset=[col])

        elif op == "fill_missing":
            if new_df[col].dtype == object:
                val = new_df[col].mode()
                val = val[0] if not val.empty else ""
            else:
                val = new_df[col].mean()
            new_df[col] = new_df[col].fillna(val)

        elif op == "fill_missing_zero":
            new_df[col] = new_df[col].fillna(0)

        elif op == "fill_missing_custom":
            custom_val = extra.get("value", "")
            new_df[col] = new_df[col].fillna(custom_val)

        elif op == "drop_nulls":
            new_df = new_df.dropna(subset=[col])

        elif op == "clean_special_chars":
            new_df[col] = new_df[col].astype(str).str.replace(r'[^a-zA-Z0-9 ]', '', regex=True)

        elif op == "to_numeric":
            new_df[col] = pd.to_numeric(new_df[col], errors='coerce')

        elif op == "trim_whitespace":
            new_df[col] = new_df[col].astype(str).str.strip()

        elif op == "to_lower":
            new_df[col] = new_df[col].astype(str).str.lower()

        elif op == "to_upper":
            new_df[col] = new_df[col].astype(str).str.upper()

        elif op == "to_title":
            new_df[col] = new_df[col].astype(str).str.title()

        elif op == "remove_outliers_iqr":
            num = pd.to_numeric(new_df[col], errors='coerce')
            q1, q3 = num.quantile(0.25), num.quantile(0.75)
            iqr = q3 - q1
            new_df = new_df[(num >= q1 - 1.5*iqr) & (num <= q3 + 1.5*iqr)]

        elif op == "clean_price":
            new_df[col] = new_df[col].astype(str).str.replace(r'[₹$€£¥,]', '', regex=True).str.strip()
            new_df[col] = pd.to_numeric(new_df[col], errors='coerce')

        elif op == "clean_commas":
            new_df[col] = new_df[col].astype(str).str.replace(',', '', regex=False)
            new_df[col] = pd.to_numeric(new_df[col], errors='coerce')

        elif op == "auto_clean_currency":
            new_df[col] = new_df[col].astype(str)
            new_df[col] = new_df[col].str.replace(r'[₹$€£¥]', '', regex=True)
            new_df[col] = new_df[col].str.replace(',', '', regex=False)
            new_df[col] = new_df[col].str.replace(r'[^\d.]', '', regex=True)
            new_df[col] = pd.to_numeric(new_df[col], errors='coerce')

        elif op == "auto_clean_ratings":
            new_df[col] = new_df[col].astype(str)
            new_df[col] = new_df[col].str.replace(r'[^\d.,KkMm]', '', regex=True)
            new_df[col] = new_df[col].str.replace('K', 'e3').str.replace('k', 'e3')
            new_df[col] = new_df[col].str.replace('M', 'e6').str.replace('m', 'e6')
            new_df[col] = pd.to_numeric(new_df[col], errors='coerce')

        elif op == "auto_clean_numbers":
            new_df[col] = new_df[col].astype(str)
            new_df[col] = new_df[col].str.replace(r'[^\d.eE+-]', '', regex=True)
            new_df[col] = pd.to_numeric(new_df[col], errors='coerce')

        elif op == "clean_mixed_numbers":
            new_df[col] = new_df[col].astype(str)
            new_df[col] = new_df[col].str.replace(r'[₹$€£¥,]', '', regex=True)
            new_df[col] = new_df[col].str.replace(r'[^\d.]', '', regex=True)
            new_df[col] = pd.to_numeric(new_df[col], errors='coerce')

        elif op == "rename_column":
            new_name = extra.get("new_name", "")
            if not new_name:
                return jsonify({"error": "New name required"}), 400
            new_df = new_df.rename(columns={col: new_name})

        elif op == "delete_column":
            new_df = new_df.drop(columns=[col])

        elif op == "custom_math":
            formula    = extra.get("formula", "")
            new_col    = extra.get("new_col", "result")
            if not formula:
                return jsonify({"error": "Formula required"}), 400
            new_df[new_col] = new_df.eval(formula)

        elif op == "replace_value":
            find    = extra.get("find", "")
            replace = extra.get("replace", "")
            new_df[col] = new_df[col].astype(str).str.replace(str(find), str(replace), regex=False)

        elif op == "regex_replace":
            pattern = extra.get("pattern", "")
            replace = extra.get("replace", "")
            new_df[col] = new_df[col].astype(str).str.replace(pattern, replace, regex=True)

        elif op == "parse_date":
            new_df[col] = pd.to_datetime(new_df[col], errors='coerce')

        else:
            return jsonify({"error": f"Unknown operation: {op}"}), 400

        set_df(new_df)
        meta = get_meta()
        preview = df_to_json_safe(new_df, page=0, page_size=100)
        return jsonify({"success": True, "meta": meta, "preview": preview})

    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ──────────────────────────────────────────────────────────────────
# API – Undo / Redo
# ──────────────────────────────────────────────────────────────────
@app.route("/api/undo", methods=["POST"])
def undo():
    if not history_store["history"]:
        return jsonify({"error": "Nothing to undo"}), 400
    history_store["redo"].append(df_store["df"].copy())
    df_store["df"] = history_store["history"].pop()
    meta = get_meta()
    preview = df_to_json_safe(df_store["df"], page=0, page_size=100)
    return jsonify({"success": True, "meta": meta, "preview": preview})

@app.route("/api/redo", methods=["POST"])
def redo():
    if not history_store["redo"]:
        return jsonify({"error": "Nothing to redo"}), 400
    history_store["history"].append(df_store["df"].copy())
    df_store["df"] = history_store["redo"].pop()
    meta = get_meta()
    preview = df_to_json_safe(df_store["df"], page=0, page_size=100)
    return jsonify({"success": True, "meta": meta, "preview": preview})

# ──────────────────────────────────────────────────────────────────
# API – Chart data
# ──────────────────────────────────────────────────────────────────
@app.route("/api/chart", methods=["POST"])
def chart():
    df = get_df()
    if df.empty:
        return jsonify({"error": "No data"}), 400

    body      = request.get_json()
    col       = body.get("col", "")
    val_col   = body.get("val_col", "")
    chart_type = body.get("chart_type", "histogram")

    try:
        if chart_type == "histogram":
            data = pd.to_numeric(df[col], errors='coerce').dropna()
            if data.empty:
                return jsonify({"error": "No numeric data in column"})
            counts, edges = np.histogram(data, bins=30)
            labels = [f"{edges[i]:.2f}" for i in range(len(edges)-1)]
            stats = {
                "mean": round(float(data.mean()), 4),
                "median": round(float(data.median()), 4),
                "std": round(float(data.std()), 4),
                "min": round(float(data.min()), 4),
                "max": round(float(data.max()), 4),
            }
            return jsonify({"type": "bar", "labels": labels,
                            "datasets": [{"label": col, "data": counts.tolist()}],
                            "stats": stats})

        elif chart_type == "bar_top10":
            counts = df[col].value_counts().head(10)
            return jsonify({"type": "bar",
                            "labels": [str(v) for v in counts.index],
                            "datasets": [{"label": "Count", "data": counts.values.tolist()}]})

        elif chart_type == "pie":
            counts = df[col].value_counts().head(10)
            return jsonify({"type": "pie",
                            "labels": [str(v) for v in counts.index],
                            "datasets": [{"data": counts.values.tolist()}]})

        elif chart_type == "boxplot":
            data = pd.to_numeric(df[col], errors='coerce').dropna()
            if data.empty:
                return jsonify({"error": "No numeric data"})
            q1   = float(data.quantile(0.25))
            q2   = float(data.median())
            q3   = float(data.quantile(0.75))
            iqr  = q3 - q1
            lower_fence = q1 - 1.5 * iqr
            upper_fence = q3 + 1.5 * iqr
            outliers = data[(data < lower_fence) | (data > upper_fence)].tolist()
            return jsonify({
                "type": "boxplot",
                "col": col,
                "min": float(data.min()),
                "q1": q1, "q2": q2, "q3": q3,
                "max": float(data.max()),
                "lower_fence": lower_fence,
                "upper_fence": upper_fence,
                "outlier_count": len(outliers),
                "mean": float(data.mean()),
                "std": float(data.std()),
            })

        elif chart_type == "groupby_bar":
            if not val_col:
                return jsonify({"error": "val_col required"})
            g = df[[col, val_col]].groupby(col)[val_col].sum().sort_values(ascending=False).head(10)
            return jsonify({"type": "bar",
                            "labels": [str(v) for v in g.index],
                            "datasets": [{"label": f"Sum of {val_col}", "data": [round(float(x),2) for x in g.values]}]})

        elif chart_type == "groupby_line":
            if not val_col:
                return jsonify({"error": "val_col required"})
            g = df[[col, val_col]].groupby(col)[val_col].sum()
            labels = [str(v) for v in g.index]
            # Limit to 60 pts for clarity
            if len(labels) > 60:
                g = g.head(60)
                labels = labels[:60]
            return jsonify({"type": "line",
                            "labels": labels,
                            "datasets": [{"label": f"Sum of {val_col}", "data": [round(float(x),2) for x in g.values]}]})

        elif chart_type == "scatter":
            if not val_col:
                return jsonify({"error": "val_col required for scatter"})
            x = pd.to_numeric(df[col], errors='coerce')
            y = pd.to_numeric(df[val_col], errors='coerce')
            mask = x.notna() & y.notna()
            sample_size = min(500, mask.sum())
            idx = np.random.choice(np.where(mask)[0], size=sample_size, replace=False) if mask.sum() > sample_size else np.where(mask)[0]
            pts = [{"x": round(float(x.iloc[i]),4), "y": round(float(y.iloc[i]),4)} for i in idx]
            return jsonify({"type": "scatter",
                            "labels": [],
                            "datasets": [{"label": f"{col} vs {val_col}", "data": pts}]})

        elif chart_type == "correlation":
            num_df = df.select_dtypes(include=[np.number]).dropna(axis=1, how='all')
            if num_df.shape[1] < 2:
                return jsonify({"error": "Need at least 2 numeric columns"})
            corr = num_df.corr().round(2)
            cols = list(corr.columns)
            matrix = corr.values.tolist()
            return jsonify({"type": "correlation", "columns": cols, "matrix": matrix})

        elif chart_type == "null_heatmap":
            nulls = {c: int(df[c].isnull().sum()) for c in df.columns}
            pct   = {c: round(df[c].isnull().mean()*100, 1) for c in df.columns}
            return jsonify({"type": "null_heatmap", "columns": list(df.columns),
                            "nulls": nulls, "pct": pct, "total_rows": len(df)})

        return jsonify({"error": f"Unknown chart type: {chart_type}"}), 400

    except Exception as e:
        return jsonify({"error": str(e)}), 500

# ──────────────────────────────────────────────────────────────────
# API – Stats
# ──────────────────────────────────────────────────────────────────
@app.route("/api/stats")
def stats():
    df = get_df()
    if df.empty:
        return jsonify({})
    num_df = df.select_dtypes(include=[np.number])
    if num_df.empty:
        return jsonify({"error": "No numeric columns"})
    desc = num_df.describe().round(4)
    result = {}
    for col in desc.columns:
        result[col] = {k: (None if pd.isna(v) else round(float(v), 4))
                       for k, v in desc[col].items()}
    return jsonify(result)

# ──────────────────────────────────────────────────────────────────
# API – Export
# ──────────────────────────────────────────────────────────────────
@app.route("/api/export")
def export():
    df = get_df()
    if df.empty:
        return jsonify({"error": "No data"}), 400
    fmt = request.args.get("fmt", "csv")
    buf = io.BytesIO()
    if fmt == "csv":
        df.to_csv(buf, index=False)
        mime = "text/csv"
        ext  = "csv"
    else:
        df.to_excel(buf, index=False)
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        ext  = "xlsx"
    buf.seek(0)
    from flask import Response
    return Response(
        buf.getvalue(),
        mimetype=mime,
        headers={"Content-Disposition": f"attachment; filename=cleaned_data.{ext}"}
    )

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
