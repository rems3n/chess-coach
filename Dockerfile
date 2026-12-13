FROM debian:bookworm-slim AS maia
RUN apt-get update && apt-get install -y --no-install-recommends git g++ ninja-build meson pkg-config python3 libeigen3-dev zlib1g-dev ca-certificates curl
WORKDIR /src
RUN git clone --depth=1 --branch v0.30.0 --recurse-submodules https://github.com/LeelaChessZero/lc0.git . && test "$(git rev-parse HEAD)" = ee6866911663485d94c1e7ff99e607c15f2110be
RUN sed -i 's/-march=native/-march=x86-64/g' meson.build && meson setup build --buildtype=release -Dgtest=false -Dispc=false -Dopencl=false -Dcudnn=false -Dplain_cuda=false -Dopenblas=false -Db_lto=false && ninja -C build -j2 lc0 && mkdir -p /opt/maia && strip -o /opt/maia/lc0 build/lc0
WORKDIR /opt/maia
RUN for i in 1100 1500 1900; do curl --retry 3 -fsSL "https://raw.githubusercontent.com/CSSLab/maia-chess/master/maia_weights/maia-$i.pb.gz" -o "maia-$i.pb.gz" || exit 1; done && \
    echo "e1cf1cd0c96b8a4fa6a275f4b9fd54ed1ffebf9fe44641b9fceded310e9619c4  maia-1100.pb.gz" | sha256sum -c - && \
    echo "35ab6f20421d59e1df3b17c5a5016947af4c6761368ef84044a9a9c7619a9a00  maia-1500.pb.gz" | sha256sum -c - && \
    echo "e2f565f42d7cd9f122557e6dc4eb84e5bbaedceda1d404dc485d3611c7c97a12  maia-1900.pb.gz" | sha256sum -c -
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends stockfish ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
COPY --from=maia /opt/maia /opt/maia
ENV NODE_ENV=production STOCKFISH_PATH=/usr/games/stockfish
CMD ["npm","start"]
