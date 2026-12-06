#!/usr/bin/env python3
"""build_osaka_rail_data.py から Google Colab ノートブック (.ipynb) を生成するヘルパー。"""

import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
script_src = (root / "scripts" / "build_osaka_rail_data.py").read_text(encoding="utf-8")

colab_tail = """

network = build_network()
with open("osakaRailNetwork.json", "w", encoding="utf-8") as f:
    json.dump(network, f, ensure_ascii=False, indent=2)

print("生成完了: osakaRailNetwork.json")
print(json.dumps(network["metadata"], ensure_ascii=False, indent=2))
"""

colab_code = script_src.split("def main()")[0].strip() + colab_tail

nb = {
    "nbformat": 4,
    "nbformat_minor": 0,
    "metadata": {
        "colab": {"provenance": [], "name": "build_osaka_rail_data.ipynb"},
        "kernelspec": {"name": "python3", "display_name": "Python 3"},
        "language_info": {"name": "python"},
    },
    "cells": [
        {
            "cell_type": "markdown",
            "metadata": {},
            "source": [
                "# 大阪チャリ鉄ナビ — 大阪府内鉄道グラフ・運賃データ生成ノートブック\n",
                "\n",
                "この Google Colab ノートブックでは、Webアプリ **大阪チャリ鉄ナビ** が読み込む `osakaRailNetwork.json` を生成・カスタマイズできます。\n",
                "\n",
                "### このノートブックでできること\n",
                "1. 大阪府内の主要9事業者・33路線・354駅・乗換ハブのグラフ構造を生成\n",
                "2. 各事業者ごとの公式距離制/区制運賃テーブル（`OPERATOR_FARES`）の編集・改定反映\n",
                "3. 生成した `osakaRailNetwork.json` をダウンロードし、アプリの `src/data/osakaRailNetwork.json` に配置\n",
            ],
        },
        {
            "cell_type": "code",
            "execution_count": None,
            "metadata": {},
            "outputs": [],
            "source": [line + "\n" for line in colab_code.splitlines()],
        },
        {
            "cell_type": "markdown",
            "metadata": {},
            "source": [
                "## ダウンロード（Google Colab用）\n",
                "以下のセルを実行すると、`osakaRailNetwork.json` がローカルPCにダウンロードされます。アプリの `src/data/osakaRailNetwork.json` を上書きしてください。\n",
            ],
        },
        {
            "cell_type": "code",
            "execution_count": None,
            "metadata": {},
            "outputs": [],
            "source": [
                "try:\n",
                "    from google.colab import files\n",
                '    files.download("osakaRailNetwork.json")\n',
                "except ImportError:\n",
                '    print("ローカル環境で実行中です。カレントディレクトリの osakaRailNetwork.json をご確認ください。")\n',
            ],
        },
    ],
}

out = root / "colab" / "build_osaka_rail_data.ipynb"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(nb, ensure_ascii=False, indent=2), encoding="utf-8")
print(f"Created {out}")
