FROM node:18-alpine

WORKDIR /app

COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000

# CHOKIDAR_USEPOLLING helps file-watching work reliably inside Docker
ENV CHOKIDAR_USEPOLLING=true

CMD ["npm", "start"]
