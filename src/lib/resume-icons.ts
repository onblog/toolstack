import phone from 'lucide-static/icons/phone.svg?raw';
import email from 'lucide-static/icons/mail.svg?raw';
import location from 'lucide-static/icons/map-pin.svg?raw';
import weixin from 'lucide-static/icons/message-circle.svg?raw';
import blog from 'lucide-static/icons/globe.svg?raw';
import { githubMarkPath } from './github-mark';
import user from 'lucide-static/icons/user-round.svg?raw';
import work from 'lucide-static/icons/briefcase-business.svg?raw';
import school from 'lucide-static/icons/graduation-cap.svg?raw';
import project from 'lucide-static/icons/folder-kanban.svg?raw';
import skills from 'lucide-static/icons/layers.svg?raw';
import code from 'lucide-static/icons/code-xml.svg?raw';
import company from 'lucide-static/icons/building-2.svg?raw';
import date from 'lucide-static/icons/calendar-days.svg?raw';
import award from 'lucide-static/icons/trophy.svg?raw';
import certificate from 'lucide-static/icons/award.svg?raw';
import language from 'lucide-static/icons/languages.svg?raw';
import portfolio from 'lucide-static/icons/panels-top-left.svg?raw';
import book from 'lucide-static/icons/book-open.svg?raw';
import link from 'lucide-static/icons/link.svg?raw';
import design from 'lucide-static/icons/pen-tool.svg?raw';
import heart from 'lucide-static/icons/heart.svg?raw';
import star from 'lucide-static/icons/star.svg?raw';
import target from 'lucide-static/icons/target.svg?raw';

const github = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" stroke="none" d="${githubMarkPath}"/></svg>`;

export const resumeIcons = [
  { id: 'phone', svg: phone, zh: '电话', en: 'Phone' },
  { id: 'email', svg: email, zh: '邮箱', en: 'Email' },
  { id: 'location', svg: location, zh: '城市', en: 'Location' },
  { id: 'weixin', svg: weixin, zh: '微信', en: 'WeChat' },
  { id: 'blog', svg: blog, zh: '主页', en: 'Website' },
  { id: 'github', svg: github, zh: 'GitHub', en: 'GitHub' },
  { id: 'user', svg: user, zh: '个人简介', en: 'Profile' },
  { id: 'work', svg: work, zh: '工作经历', en: 'Experience' },
  { id: 'school', svg: school, zh: '教育背景', en: 'Education' },
  { id: 'project', svg: project, zh: '项目经验', en: 'Projects' },
  { id: 'skills', svg: skills, zh: '专业技能', en: 'Skills' },
  { id: 'code', svg: code, zh: '编程', en: 'Code' },
  { id: 'company', svg: company, zh: '公司', en: 'Company' },
  { id: 'date', svg: date, zh: '日期', en: 'Date' },
  { id: 'award', svg: award, zh: '获奖荣誉', en: 'Awards' },
  { id: 'certificate', svg: certificate, zh: '证书', en: 'Certificates' },
  { id: 'language', svg: language, zh: '语言', en: 'Languages' },
  { id: 'portfolio', svg: portfolio, zh: '作品集', en: 'Portfolio' },
  { id: 'book', svg: book, zh: '出版物', en: 'Publications' },
  { id: 'link', svg: link, zh: '链接', en: 'Link' },
  { id: 'design', svg: design, zh: '设计', en: 'Design' },
  { id: 'heart', svg: heart, zh: '兴趣', en: 'Hobbies' },
  { id: 'star', svg: star, zh: '亮点', en: 'Highlights' },
  { id: 'target', svg: target, zh: '求职意向', en: 'Objective' }
];
