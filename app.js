require('dotenv').config()
const authController = require('./controllers/authController');
const express=require('express');
const path=require('path');
const mongoose=require('mongoose')
const app=express();

mongoose.connect(process.env.MONGO_URI)
.then(()=>console.log('📦 Connected to SNEAKO Database!'))
.catch((err) => console.log('Database connection error:', err));

app.set('view engine','ejs');
app.set('views',path.join(__dirname,'views'))

app.use(express.static(path.join(__dirname,'public')));

app.use(express.urlencoded({extended:true}));
app.use(express.json());

app.get('/login',(req,res)=>{
    res.render('login')
})

app.get('/signup',(req,res)=>{
    res.render('signup')
});

const PORT=process.env.PORT || 3000;


app.post('/signup', authController.registerUser);
app.post('/login', authController.loginUser);

app.listen(PORT, () => {
    console.log(`🚀 SNEAKO server is alive! Go to http://localhost:${PORT}/signup`);
});