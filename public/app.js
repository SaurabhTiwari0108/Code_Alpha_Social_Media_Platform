const API_URL = '/api';

let currentUser = null;
let currentToken = null;
let socket = null;
let currentChatUserId = null;

document.addEventListener('DOMContentLoaded', () => {
    const storedUser = localStorage.getItem('miniSocialUser');
    const storedToken = localStorage.getItem('miniSocialToken');
    if (storedUser && storedToken) {
        currentUser = JSON.parse(storedUser);
        currentToken = storedToken;
        initApp();
    } else {
        loadAuthView();
    }
});

async function fetchApi(endpoint, options = {}) {
    if (!options.headers) options.headers = {};
    options.headers['Content-Type'] = 'application/json';
    if (currentToken) {
        options.headers['Authorization'] = `Bearer ${currentToken}`;
    }
    
    const res = await fetch(`${API_URL}${endpoint}`, options);
    const data = await res.json();
    
    if (!res.ok) {
        if (res.status === 401 || res.status === 403) logout();
        throw new Error(data.error || 'API Error');
    }
    return data;
}

function initApp() {
    document.getElementById('sidebar').classList.remove('hidden');
    renderCurrentUserInfo();
    initSocket();
    showView('feed');
}

function initSocket() {
    if (socket) socket.disconnect();
    socket = io({ auth: { token: currentToken } });

    socket.on('receive_message', (msg) => {
        if (currentChatUserId && (msg.sender_id == currentChatUserId || msg.receiver_id == currentChatUserId)) {
            appendMessage(msg);
        }
    });

    socket.on('new_post', () => {
        if (document.getElementById('feed-view').classList.contains('active')) loadFeed();
    });
    
    socket.on('new_notification', (data) => {
        document.getElementById('notif-badge').classList.remove('hidden');
        if (document.getElementById('notifications-view').classList.contains('active')) loadNotifications();
    });
}

function showView(viewName) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(`${viewName}-view`).classList.add('active');

    if (viewName === 'feed') loadFeed();
    if (viewName === 'chat') loadChatUsers();
    if (viewName === 'notifications') loadNotifications();
}

// --- AUTHENTICATION ---
function loadAuthView() {
    document.getElementById('sidebar').classList.add('hidden');
    showView('auth');
}

function switchAuthTab(tab) {
    document.querySelectorAll('.auth-tab').forEach(b => b.classList.remove('active'));
    event.target.classList.add('active');
    
    if (tab === 'login') {
        document.getElementById('login-form').style.display = 'block';
        document.getElementById('register-form').style.display = 'none';
    } else {
        document.getElementById('login-form').style.display = 'none';
        document.getElementById('register-form').style.display = 'block';
    }
}

async function handleLogin(e) {
    e.preventDefault();
    document.getElementById('login-error').innerText = '';
    try {
        const data = await fetchApi('/login', {
            method: 'POST',
            body: JSON.stringify({
                username: document.getElementById('login-username').value,
                password: document.getElementById('login-password').value
            })
        });
        finishLogin(data.user, data.token);
    } catch (err) { document.getElementById('login-error').innerText = err.message; }
}

async function handleRegister(e) {
    e.preventDefault();
    document.getElementById('reg-error').innerText = '';
    try {
        const username = document.getElementById('reg-username').value;
        const password = document.getElementById('reg-password').value;
        await fetchApi('/register', {
            method: 'POST',
            body: JSON.stringify({
                username, password,
                name: document.getElementById('reg-name').value,
                bio: document.getElementById('reg-bio').value,
                avatar: document.getElementById('reg-avatar').value
            })
        });
        const data = await fetchApi('/login', { method: 'POST', body: JSON.stringify({ username, password }) });
        finishLogin(data.user, data.token);
    } catch (err) { document.getElementById('reg-error').innerText = err.message; }
}

function finishLogin(user, token) {
    currentUser = user;
    currentToken = token;
    localStorage.setItem('miniSocialUser', JSON.stringify(user));
    localStorage.setItem('miniSocialToken', token);
    initApp();
}

function logout() {
    currentUser = null;
    currentToken = null;
    if (socket) socket.disconnect();
    localStorage.removeItem('miniSocialUser');
    localStorage.removeItem('miniSocialToken');
    loadAuthView();
}

function renderCurrentUserInfo() {
    const container = document.getElementById('current-user-info');
    document.getElementById('compose-avatar').src = currentUser.avatar;
    container.innerHTML = `
        <img src="${currentUser.avatar}" alt="${currentUser.name}">
        <div>
            <div style="font-weight: 600; font-size: 14px; color: var(--text-main);">${currentUser.username}</div>
            <div style="color: var(--text-muted); font-size: 12px;">${currentUser.name}</div>
        </div>
    `;
}

// --- FEED & POSTS ---
async function loadFeed() {
    try {
        const posts = await fetchApi('/posts');
        renderFeedPosts(posts);
    } catch (err) { console.error('Failed to load feed', err); }
}

async function createPost() {
    const input = document.getElementById('post-content');
    const imageInput = document.getElementById('post-image-url');
    const content = input.value.trim();
    const image_url = imageInput.value.trim();
    if (!content && !image_url) return;

    try {
        await fetchApi('/posts', { method: 'POST', body: JSON.stringify({ content, image_url }) });
        input.value = '';
        imageInput.value = '';
    } catch (err) { console.error('Failed to create post', err); }
}

function renderFeedPosts(posts) {
    const container = document.getElementById('feed-posts');
    if (posts.length === 0) {
        container.innerHTML = '<p style="text-align: center; color: var(--text-muted); padding: 40px;">No posts yet. Follow people to see their posts!</p>';
        return;
    }

    container.innerHTML = posts.map(post => `
        <div class="post">
            <div class="post-header" onclick="loadProfile(${post.user_id})">
                <img src="${post.avatar}" alt="${post.name}">
                <div class="post-author">${post.username}</div>
                <div class="post-time">${timeSince(new Date(post.created_at))}</div>
            </div>
            ${post.image_url ? `<img src="${escapeHTML(post.image_url)}" class="post-image" alt="Post attachment" onerror="this.style.display='none'">` : ''}
            <div class="post-actions">
                <button class="action-btn ${post.is_liked ? 'liked' : ''}" onclick="toggleLike(${post.id}, 'feed')">
                    <i class="${post.is_liked ? 'fa-solid' : 'fa-regular'} fa-heart"></i>
                </button>
                <button class="action-btn" onclick="toggleComments(${post.id})">
                    <i class="fa-regular fa-comment"></i>
                </button>
            </div>
            <div class="likes-count" id="likes-count-${post.id}">${post.likes_count} likes</div>
            ${post.content ? `<div class="post-content"><strong>${post.username}</strong> ${escapeHTML(post.content)}</div>` : ''}
            
            <div id="comments-section-${post.id}" class="comments-section" style="display:none;">
                <div id="comments-list-${post.id}"></div>
                <div class="compose-comment">
                    <input type="text" id="comment-input-${post.id}" placeholder="Add a comment...">
                    <button onclick="postComment(${post.id})">Post</button>
                </div>
            </div>
        </div>
    `).join('');
}

// --- PROFILE ---
function showMyProfile() { loadProfile(currentUser.id); }

async function loadProfile(userId) {
    document.getElementById('profile-view').dataset.userId = userId;
    showView('profile');
    try {
        const user = await fetchApi(`/users/${userId}`);
        let followStatus = 'none';
        if (userId != currentUser.id) {
            const followData = await fetchApi(`/users/${userId}/isfollowing`);
            followStatus = followData.status; // none, pending, accepted
        }

        let followBtnText = 'Follow';
        let followBtnBg = 'var(--primary)';
        let followBtnColor = '#fff';
        
        if (followStatus === 'pending') {
            followBtnText = 'Requested';
            followBtnBg = '#efefef';
            followBtnColor = '#000';
        } else if (followStatus === 'accepted') {
            followBtnText = 'Following';
            followBtnBg = '#efefef';
            followBtnColor = '#000';
        }

        document.getElementById('profile-details').innerHTML = `
            <img src="${user.avatar}" alt="${user.name}" class="profile-avatar">
            <div class="profile-info">
                <div class="profile-title-row">
                    <div class="profile-username">${user.username}</div>
                    ${userId != currentUser.id ? `
                        <button class="primary-btn" onclick="toggleFollow(${userId})" style="background: ${followBtnBg}; color: ${followBtnColor};">
                            ${followBtnText}
                        </button>
                        ${followStatus === 'accepted' ? `<button class="primary-btn" onclick="openChatWith(${userId})" style="background: #efefef; color: #000;">Message</button>` : ''}
                    ` : ''}
                </div>
                <div class="profile-stats">
                    <span><strong>${user.followers_count}</strong> followers</span>
                    <span><strong>${user.following_count}</strong> following</span>
                </div>
                <div class="profile-bio-container">
                    <div class="profile-name">${user.name}</div>
                    <div>${escapeHTML(user.bio || '')}</div>
                </div>
            </div>
        `;

        if (userId === currentUser.id || followStatus === 'accepted') {
            const posts = await fetchApi(`/users/${userId}/posts`);
            const postsContainer = document.getElementById('profile-posts');
            postsContainer.innerHTML = posts.map(post => `
                <div class="grid-post" onclick="alert('View post functionality can go here!')">
                    <img src="${post.image_url || 'https://via.placeholder.com/400?text=Text+Post'}" onerror="this.src='https://via.placeholder.com/400?text=Text+Post'">
                    <div class="grid-overlay">
                        <span><i class="fa-solid fa-heart"></i> ${post.likes_count}</span>
                        <span><i class="fa-solid fa-comment"></i> ${post.comments_count}</span>
                    </div>
                </div>
            `).join('');
        } else {
            document.getElementById('profile-posts').innerHTML = '<div style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-muted);">This account is private. Follow to see their posts.</div>';
        }
    } catch (err) { console.error('Failed to load profile', err); }
}

async function toggleFollow(targetId) {
    try {
        await fetchApi(`/users/${targetId}/follow`, { method: 'POST' });
        loadProfile(targetId); 
    } catch (err) { console.error('Failed to toggle follow', err); }
}

// --- NOTIFICATIONS ---
async function loadNotifications() {
    document.getElementById('notif-badge').classList.add('hidden');
    try {
        const notifs = await fetchApi('/notifications');
        const container = document.getElementById('notifications-list');
        if (notifs.length === 0) {
            container.innerHTML = '<p style="text-align: center; color: var(--text-muted); padding: 40px;">No new notifications.</p>';
            return;
        }
        
        container.innerHTML = notifs.map(n => {
            if (n.type === 'follow_request') {
                return `
                    <div class="notification-item">
                        <img src="${n.avatar}" onclick="loadProfile(${n.sender_id})" style="cursor:pointer;">
                        <div class="notification-info">
                            <strong>${n.username}</strong> requested to follow you.
                            <div style="color: var(--text-muted); font-size: 12px;">${timeSince(new Date(n.created_at))}</div>
                        </div>
                        <div class="notification-actions">
                            <button class="btn-small btn-confirm" onclick="handleRequest(${n.sender_id}, 'accept')">Confirm</button>
                            <button class="btn-small btn-delete" onclick="handleRequest(${n.sender_id}, 'decline')">Delete</button>
                        </div>
                    </div>
                `;
            }
            return '';
        }).join('');
    } catch(err) { console.error(err); }
}

async function handleRequest(senderId, action) {
    try {
        await fetchApi(`/requests/${senderId}/${action}`, { method: 'POST' });
        loadNotifications();
    } catch(err) { console.error(err); }
}

// --- CHAT / MESSAGES ---
function loadChatView() { showView('chat'); }

async function loadChatUsers() {
    try {
        const users = await fetchApi('/users');
        const list = document.getElementById('chat-users-list');
        list.innerHTML = `<div style="padding: 24px 20px; font-weight: 700; font-size: 20px; border-bottom: 1px solid var(--border);">Messages</div>` + 
        users.map(u => `
            <div class="chat-user-item ${currentChatUserId == u.id ? 'active' : ''}" onclick="openChatWith(${u.id}, '${u.username}', '${u.avatar}')">
                <img src="${u.avatar}">
                <div>
                    <div style="font-weight: 500;">${u.name}</div>
                    <div style="color: var(--text-muted); font-size: 14px;">${u.username}</div>
                </div>
            </div>
        `).join('');
    } catch (err) { console.error('Failed to load users for chat', err); }
}

function openChatWith(userId, username, avatar) {
    currentChatUserId = userId;
    showView('chat');
    document.getElementById('empty-chat-state').style.display = 'none';
    document.getElementById('chat-main-area').style.display = 'flex';
    
    if (!username) {
        fetchApi(`/users/${userId}`).then(u => setChatHeader(u.username, u.avatar));
    } else {
        setChatHeader(username, avatar);
    }
    
    document.querySelectorAll('.chat-user-item').forEach(el => el.classList.remove('active'));
    loadChatHistory(userId);
}

function setChatHeader(username, avatar) {
    document.getElementById('chat-header').innerHTML = `
        <img src="${avatar}">
        <span>${username}</span>
    `;
}

async function loadChatHistory(targetId) {
    try {
        const messages = await fetchApi(`/messages/${targetId}`);
        const container = document.getElementById('chat-messages');
        container.innerHTML = '';
        messages.forEach(msg => appendMessage(msg));
    } catch (err) { console.error('Failed to load chat history', err); }
}

function appendMessage(msg) {
    const container = document.getElementById('chat-messages');
    const isSent = msg.sender_id === currentUser.id;
    const div = document.createElement('div');
    div.className = `msg-bubble ${isSent ? 'sent' : 'received'}`;
    div.innerText = msg.content;
    container.appendChild(div);
    container.scrollTop = container.scrollHeight;
}

function sendMessage() {
    const input = document.getElementById('chat-input');
    const content = input.value.trim();
    if (!content || !currentChatUserId) return;
    
    socket.emit('send_message', { receiverId: currentChatUserId, content });
    input.value = '';
}

// --- INTERACTIONS (LIKES & COMMENTS) ---
async function toggleLike(postId, view) {
    try {
        await fetchApi(`/posts/${postId}/like`, { method: 'POST' });
        if (view === 'feed') loadFeed();
    } catch (err) { console.error('Failed to toggle like', err); }
}

async function toggleComments(postId) {
    const section = document.getElementById(`comments-section-${postId}`);
    if (section.style.display === 'none') {
        section.style.display = 'block';
        loadComments(postId);
    } else {
        section.style.display = 'none';
    }
}

async function loadComments(postId) {
    try {
        const comments = await fetchApi(`/posts/${postId}/comments`);
        document.getElementById(`comments-list-${postId}`).innerHTML = comments.map(c => `
            <div class="comment">
                <span class="comment-author">${c.username}</span>
                <span class="comment-text">${escapeHTML(c.content)}</span>
            </div>
        `).join('');
    } catch (err) { console.error('Failed to load comments', err); }
}

async function postComment(postId) {
    const input = document.getElementById(`comment-input-${postId}`);
    if (!input.value.trim()) return;
    try {
        await fetchApi(`/posts/${postId}/comments`, { method: 'POST', body: JSON.stringify({ content: input.value.trim() }) });
        input.value = '';
        loadComments(postId);
    } catch (err) { console.error('Failed to post comment', err); }
}

// --- SEARCH ---
async function searchUsers() {
    const input = document.getElementById('search-input');
    const query = input.value.trim();
    const resultsContainer = document.getElementById('search-results');
    
    if (!query) {
        resultsContainer.innerHTML = '';
        return;
    }

    try {
        const users = await fetchApi(`/search?q=${encodeURIComponent(query)}`);
        
        if (users.length === 0) {
            resultsContainer.innerHTML = '<p style="color: var(--text-muted); text-align: center;">No users found.</p>';
            return;
        }

        resultsContainer.innerHTML = users.map(u => `
            <div class="search-user-item" onclick="loadProfile(${u.id})">
                <img src="${u.avatar}" alt="${u.name}">
                <div class="search-user-info">
                    <div class="search-user-name">${u.name}</div>
                    <div class="search-user-username">${u.username}</div>
                </div>
            </div>
        `).join('');
    } catch (err) { console.error('Search failed', err); }
}

function escapeHTML(str) {
    return String(str).replace(/[&<>'"]/g, tag => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    }[tag] || tag));
}

function timeSince(date) {
    const seconds = Math.floor((new Date() - date) / 1000);
    let interval = seconds / 31536000;
    if (interval > 1) return Math.floor(interval) + "y";
    interval = seconds / 2592000;
    if (interval > 1) return Math.floor(interval) + "mo";
    interval = seconds / 86400;
    if (interval > 1) return Math.floor(interval) + "d";
    interval = seconds / 3600;
    if (interval > 1) return Math.floor(interval) + "h";
    interval = seconds / 60;
    if (interval > 1) return Math.floor(interval) + "m";
    return Math.floor(seconds) + "s";
}
