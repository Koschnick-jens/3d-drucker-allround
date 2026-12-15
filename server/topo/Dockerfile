# KoschiPrint Topologie-Optimierung: gmsh + CalculiX (ccx) + beso + Glaettung
FROM debian:bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends calculix-ccx gmsh python3 python3-numpy python3-matplotlib \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10090 --home /app topo
WORKDIR /app
COPY app.py pipeline.py smooth_stl.py ./
COPY beso ./beso
ENV CCX=/usr/bin/ccx GMSH=/usr/bin/gmsh PYTHON=/usr/bin/python3 \
    TOPO_DATA=/data/jobs TOPO_PORT=8090 TOPO_CPU=2 TOPO_TTL=3600 \
    TOPO_MAX_ELEMENTS=60000 TOPO_MAX_ITER=90 TOPO_TIMEOUT=1500 PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HOME=/tmp
RUN mkdir -p /data/jobs && chown -R topo /data
USER topo
EXPOSE 8090
HEALTHCHECK --interval=60s --timeout=5s CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8090/health')"
CMD ["python3", "app.py"]
