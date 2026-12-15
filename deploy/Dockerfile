# QSL Terminal in a container.
#   docker build -f deploy/Dockerfile -t qsl-terminal .
#   docker run -p 8210:8210 -e EODHD_API_KEY=your_key -e TERMINAL_PASSWORD=choose_one -v qsl-terminal-data:/data qsl-terminal
FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY terminal ./terminal
ENV TERMINAL_DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 8210
RUN useradd --create-home terminal && mkdir -p /data && chown terminal /data
USER terminal
CMD ["python", "-m", "uvicorn", "terminal.app:app", "--host", "0.0.0.0", "--port", "8210"]
