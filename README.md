# Mini Social Media Web App

A full-stack, mini social media platform built with Express.js (Node.js), SQLite, and Vanilla JavaScript on the frontend. The project features JWT authentication, custom feeds, profile pages, post liking, and user following.

## Features

- **User Authentication**: Secure Registration and Login using JWT and bcrypt.
- **User Profiles**: View stats (followers/following) and all posts from a specific user.
- **Custom Home Feed**: The main feed selectively displays posts only from the authenticated user and the users they follow.
- **Posts & Comments**: Create text posts with optional image URLs. Comment on any post.
- **Like & Follow System**: Like posts and follow/unfollow other users.
- **Premium UI**: Custom "Glassmorphism" dark-mode styling with smooth animations.

## Tech Stack

- **Frontend**: HTML5, CSS3 (Vanilla), JavaScript (Vanilla ES6)
- **Backend**: Node.js, Express.js
- **Database**: SQLite3
- **Authentication**: JSON Web Tokens (JWT), bcryptjs

## Setup Instructions

### Prerequisites
- [Node.js](https://nodejs.org/en/) installed on your machine.

### Installation

1. Clone or download the repository.
2. Open a terminal and navigate to the project directory.
3. Install the dependencies:
   ```bash
   npm install
   ```

### Running the App

1. Start the backend server:
   ```bash
   node backend/server.js
   ```
2. The server will automatically create an SQLite database file (`backend/database.sqlite`) on first run and seed it with demo data.
3. Open your web browser and navigate to:
   ```
   http://localhost:3000
   ```

## Seed Data

To test the application immediately, the database is seeded with two users. Both have the password `password123`:

1. **Username**: `demo_user`
   **Password**: `password123`
2. **Username**: `jane_doe`
   **Password**: `password123`

You can also register a brand new account from the login screen!
