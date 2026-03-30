module.exports = {
  apps: [
    {
      name: 'datacleaner',
      script: 'python3',
      args: 'app.py',
      cwd: '/home/user/datacleaner',
      env: {
        FLASK_ENV: 'production',
      },
      watch: false,
      instances: 1,
      exec_mode: 'fork'
    }
  ]
}
