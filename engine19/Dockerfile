ARG BASE=my-stockfish:latest
FROM ${BASE}
COPY --chmod=0755 .build/stockfish/stockfish-linux-x86-64-universal /usr/games/stockfish
COPY .build/stockfish/Copying.txt .build/stockfish/AUTHORS /usr/share/doc/stockfish19/
ENTRYPOINT ["/usr/games/stockfish"]
