INPUT ?= data/raw/DATA_SITE_202612090805.xlsx
PORT  ?= 8000

.PHONY: install data test serve all

install:
	pip install -r requirements.txt

data:
	python3 pipeline/build_data.py --input $(INPUT) --outdir web/data

test:
	python3 -m pytest -q tests

serve:
	python3 -m server --port $(PORT)

static:
	@echo "Mở http://localhost:$(PORT)"
	python3 -m http.server $(PORT) -d web

all: test data serve
