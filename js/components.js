// Social media pages, shown as icons in the footer of every page.
// Paste the full page address for each account. Leave '' to hide that icon.
// Keep these the same as SITE_SETTINGS.social in index.html.
const SOCIAL_LINKS = {
  youtube: '',
  instagram: '',
  facebook: '',
  linkedin: '',
  x: '',
  tiktok: ''
};

const SOCIAL_ICONS = {
  youtube: { label: 'YouTube', path: '<path fill="currentColor" d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z"/>' },
  instagram: { label: 'Instagram', path: '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/></g>' },
  facebook: { label: 'Facebook', path: '<path fill="currentColor" d="M24 12a12 12 0 1 0-13.9 11.9v-8.4h-3V12h3V9.4c0-3 1.8-4.7 4.5-4.7 1.3 0 2.7.2 2.7.2v3h-1.5c-1.5 0-2 .9-2 1.9V12h3.4l-.5 3.5h-2.9v8.4A12 12 0 0 0 24 12Z"/>' },
  linkedin: { label: 'LinkedIn', path: '<path fill="currentColor" d="M20.4 20.5h-3.6v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.3V9h3.4v1.6h.1c.5-.9 1.6-1.8 3.4-1.8 3.6 0 4.3 2.4 4.3 5.5v6.2ZM5.3 7.4a2.1 2.1 0 1 1 0-4.2 2.1 2.1 0 0 1 0 4.2ZM7.1 20.5H3.5V9h3.6v11.5ZM22.2 0H1.8C.8 0 0 .8 0 1.7v20.6c0 .9.8 1.7 1.8 1.7h20.4c1 0 1.8-.8 1.8-1.7V1.7C24 .8 23.2 0 22.2 0Z"/>' },
  x: { label: 'X (Twitter)', path: '<path fill="currentColor" d="M18.2 2.3h3.4l-7.4 8.4 8.7 11.5h-6.8l-5.3-7-6.1 7H1.3l7.9-9L.9 2.3h7l4.8 6.4 5.5-6.4Zm-1.2 17.9h1.9L7 4.2H5Z"/>' },
  tiktok: { label: 'TikTok', path: '<path fill="currentColor" d="M16.6 5.8A4.3 4.3 0 0 1 15.5 3h-3.1v12.4a2.6 2.6 0 1 1-1.8-2.5V9.7a5.7 5.7 0 1 0 4.9 5.7V9a7.4 7.4 0 0 0 4.3 1.4V7.3a4.3 4.3 0 0 1-3.2-1.5Z"/>' }
};

function socialLinksHTML() {
  const items = Object.entries(SOCIAL_LINKS)
    .filter(([key, url]) => SOCIAL_ICONS[key] && /^https:\/\/[^\s"'<>`]+$/.test(url || ''))
    .map(([key, url]) => `<li><a href="${url}" target="_blank" rel="noopener noreferrer" aria-label="Infogentechnix on ${SOCIAL_ICONS[key].label} (opens in a new tab)" class="w-10 h-10 rounded-lg border border-purple-800 flex items-center justify-center hover:text-white hover:border-purple-500 transition-colors"><svg viewBox="0 0 24 24" class="w-5 h-5" aria-hidden="true">${SOCIAL_ICONS[key].path}</svg></a></li>`);
  return items.length ? `<ul class="flex flex-wrap gap-3 mt-4" aria-label="Infogentechnix on social media">${items.join('')}</ul>` : '';
}


const HEADER_HTML = `
<nav class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
  <div class="flex justify-between items-center h-20">
    <!-- Logo -->
    <a href="index.html" class="flex items-center">
      <img src="assets/962996a52c5c80be9fa0e78516709fd58031e489.png" alt="Infogentechnix" class="h-16 w-auto" />
    </a>

    <!-- Desktop Navigation -->
    <div class="hidden lg:flex items-center space-x-8">
      <a href="index.html" class="text-gray-700 hover:text-purple-600 transition-colors">Home</a>
      <a href="about-us.html" class="text-gray-700 hover:text-purple-600 transition-colors">About Us</a>
      
      <!-- Services Dropdown -->
      <div class="relative group">
        <button class="text-gray-700 hover:text-purple-600 transition-colors flex items-center gap-1">
          Services
          <i data-lucide="chevron-down" class="w-4 h-4"></i>
        </button>
        <div class="absolute top-full left-0 mt-2 w-72 bg-white shadow-lg rounded-lg py-2 opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 z-50">
          <a href="services.html" class="block px-4 py-2 text-gray-700 hover:bg-purple-50 hover:text-purple-600">All Services</a>
          <a href="custom-software-development.html" class="block px-4 py-2 text-gray-700 hover:bg-purple-50 hover:text-purple-600">Custom Software Development</a>
          <a href="website-development.html" class="block px-4 py-2 text-gray-700 hover:bg-purple-50 hover:text-purple-600">Website Development</a>
          <a href="mobile-app-development.html" class="block px-4 py-2 text-gray-700 hover:bg-purple-50 hover:text-purple-600">Mobile App Development</a>
          <a href="cloud-migration-services.html" class="block px-4 py-2 text-gray-700 hover:bg-purple-50 hover:text-purple-600">Cloud Migration Services</a>
          <a href="it-hardware-software-reselling.html" class="block px-4 py-2 text-gray-700 hover:bg-purple-50 hover:text-purple-600">IT Hardware & Software Reselling</a>
          <a href="hardware-recycling-digital-donation.html" class="block px-4 py-2 text-gray-700 hover:bg-purple-50 hover:text-purple-600">Hardware Recycling & Digital Donation</a>
          <a href="ai-integration-services.html" class="block px-4 py-2 text-gray-700 hover:bg-purple-50 hover:text-purple-600">AI Integration Services</a>
        </div>
      </div>

      <a href="industries.html" class="text-gray-700 hover:text-purple-600 transition-colors">Industries</a>
      <a href="portfolio.html" class="text-gray-700 hover:text-purple-600 transition-colors">Portfolio</a>
      <a href="projects.html" class="text-gray-700 hover:text-purple-600 transition-colors">Projects</a>
      <a href="partnerships.html" class="text-gray-700 hover:text-purple-600 transition-colors">Partnerships</a>
      <a href="resources.html" class="text-gray-700 hover:text-purple-600 transition-colors">Resources</a>
      <a href="insights.html" class="text-gray-700 hover:text-purple-600 transition-colors">Insights</a>
      <a href="careers.html" class="text-gray-700 hover:text-purple-600 transition-colors">Careers</a>
      <a href="contact-us.html" class="bg-purple-600 text-white px-6 py-2 rounded-lg hover:bg-purple-700 transition-colors">Contact Us</a>
    </div>

    <!-- Mobile Menu Button -->
    <button id="mobile-menu-btn" class="lg:hidden text-gray-700" aria-label="Open menu" aria-expanded="false" aria-controls="mobile-menu">
      <i data-lucide="menu" class="w-6 h-6"></i>
    </button>
  </div>

  <!-- Mobile Menu -->
  <div id="mobile-menu" class="hidden lg:hidden py-4 space-y-2">
    <a href="index.html" class="block py-2 text-gray-700 hover:text-purple-600">Home</a>
    <a href="about-us.html" class="block py-2 text-gray-700 hover:text-purple-600">About Us</a>
    
    <div>
      <button id="mobile-services-btn" class="w-full text-left py-2 text-gray-700 hover:text-purple-600 flex items-center justify-between">
        Services
        <i id="mobile-services-icon" data-lucide="chevron-down" class="w-4 h-4 transition-transform"></i>
      </button>
      <div id="mobile-services-menu" class="hidden pl-4 space-y-2">
        <a href="services.html" class="block py-2 text-gray-600 hover:text-purple-600">All Services</a>
        <a href="custom-software-development.html" class="block py-2 text-gray-600 hover:text-purple-600">Custom Software Development</a>
        <a href="website-development.html" class="block py-2 text-gray-600 hover:text-purple-600">Website Development</a>
        <a href="mobile-app-development.html" class="block py-2 text-gray-600 hover:text-purple-600">Mobile App Development</a>
        <a href="cloud-migration-services.html" class="block py-2 text-gray-600 hover:text-purple-600">Cloud Migration Services</a>
        <a href="it-hardware-software-reselling.html" class="block py-2 text-gray-600 hover:text-purple-600">IT Hardware & Software Reselling</a>
        <a href="hardware-recycling-digital-donation.html" class="block py-2 text-gray-600 hover:text-purple-600">Hardware Recycling & Digital Donation</a>
        <a href="ai-integration-services.html" class="block py-2 text-gray-600 hover:text-purple-600">AI Integration Services</a>
      </div>
    </div>

    <a href="industries.html" class="block py-2 text-gray-700 hover:text-purple-600">Industries</a>
    <a href="portfolio.html" class="block py-2 text-gray-700 hover:text-purple-600">Portfolio</a>
    <a href="projects.html" class="block py-2 text-gray-700 hover:text-purple-600">Projects</a>
    <a href="partnerships.html" class="block py-2 text-gray-700 hover:text-purple-600">Partnerships</a>
    <a href="resources.html" class="block py-2 text-gray-700 hover:text-purple-600">Resources</a>
    <a href="insights.html" class="block py-2 text-gray-700 hover:text-purple-600">Insights</a>
    <a href="careers.html" class="block py-2 text-gray-700 hover:text-purple-600">Careers</a>
    <a href="contact-us.html" class="block py-2 text-purple-600 font-semibold">Contact Us</a>
  </div>
</nav>
`;

const FOOTER_HTML = `
<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
  <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
    <!-- Company Info -->
    <div>
      <a href="index.html" class="inline-block mb-4">
        <img src="assets/962996a52c5c80be9fa0e78516709fd58031e489.png" alt="Infogentechnix" class="h-12 w-auto bg-white rounded-lg p-1" />
      </a>
      <p class="text-sm mb-4">
        Your trusted IT solutions partner delivering secure, scalable software, web, mobile, and cloud solutions.
      </p>
      <div class="space-y-2">
        <div class="flex items-start gap-2">
          <i data-lucide="map-pin" class="w-4 h-4 mt-1 flex-shrink-0"></i>
          <span class="text-sm">Parramatta, Sydney, NSW 2150, Australia</span>
        </div>
        <div class="flex items-center gap-2">
          <i data-lucide="phone" class="w-4 h-4 flex-shrink-0"></i>
          <a href="tel:+61410824546" class="text-sm hover:text-purple-400">
            +61 410 824 546
          </a>
        </div>
        <div class="flex items-center gap-2">
          <i data-lucide="mail" class="w-4 h-4 flex-shrink-0"></i>
          <a href="mailto:info@infogentechnix.com" class="text-sm hover:text-purple-400">
            info@infogentechnix.com
          </a>
        </div>
      </div>
      ${socialLinksHTML()}
    </div>

    <!-- Quick Links -->
    <div>
      <h4 class="text-white font-semibold mb-4">Quick Links</h4>
      <ul class="space-y-2">
        <li><a href="about-us.html" class="text-sm hover:text-purple-400 transition-colors">About Us</a></li>
        <li><a href="services.html" class="text-sm hover:text-purple-400 transition-colors">Services</a></li>
        <li><a href="industries.html" class="text-sm hover:text-purple-400 transition-colors">Industries</a></li>
        <li><a href="portfolio.html" class="text-sm hover:text-purple-400 transition-colors">Portfolio</a></li>
        <li><a href="projects.html" class="text-sm hover:text-purple-400 transition-colors">Projects</a></li>
        <li><a href="gallery.html" class="text-sm hover:text-purple-400 transition-colors">Gallery</a></li>
        <li><a href="careers.html" class="text-sm hover:text-purple-400 transition-colors">Careers</a></li>
        <li><a href="contact-us.html" class="text-sm hover:text-purple-400 transition-colors">Contact Us</a></li>
      </ul>
    </div>

    <!-- Services -->
    <div>
      <h4 class="text-white font-semibold mb-4">Services</h4>
      <ul class="space-y-2">
        <li><a href="custom-software-development.html" class="text-sm hover:text-purple-400 transition-colors">Custom Software</a></li>
        <li><a href="website-development.html" class="text-sm hover:text-purple-400 transition-colors">Website Development</a></li>
        <li><a href="mobile-app-development.html" class="text-sm hover:text-purple-400 transition-colors">Mobile Apps</a></li>
        <li><a href="cloud-migration-services.html" class="text-sm hover:text-purple-400 transition-colors">Cloud Migration</a></li>
        <li><a href="it-hardware-software-reselling.html" class="text-sm hover:text-purple-400 transition-colors">Hardware & Software</a></li>
        <li><a href="ai-integration-services.html" class="text-sm hover:text-purple-400 transition-colors">AI Integration</a></li>
      </ul>
    </div>

    <!-- Legal -->
    <div>
      <h4 class="text-white font-semibold mb-4">Legal & Support</h4>
      <ul class="space-y-2">
        <li><a href="privacy-policy.html" class="text-sm hover:text-purple-400 transition-colors">Privacy Policy</a></li>
        <li><a href="terms-of-use.html" class="text-sm hover:text-purple-400 transition-colors">Terms of Use</a></li>
        <li><a href="service-level-agreement.html" class="text-sm hover:text-purple-400 transition-colors">Service Level Agreement (SLA)</a></li>
        <li><a href="support-downloads.html" class="text-sm hover:text-purple-400 transition-colors">Support & Downloads</a></li>
        <li><a href="resources.html" class="text-sm hover:text-purple-400 transition-colors">FAQs</a></li>
      </ul>
    </div>
  </div>

  <section aria-label="Acknowledgement of Country" class="mt-10 flex flex-col sm:flex-row gap-4 items-start border border-purple-800 rounded-lg p-5">
    <div class="flex gap-2 flex-none"><svg class="rounded-sm ring-1 ring-white/20" viewBox="0 0 30 20" width="36" height="24" role="img" aria-label="Aboriginal flag"><rect width="30" height="10" fill="#000"/><rect y="10" width="30" height="10" fill="#c8102e"/><circle cx="15" cy="10" r="5" fill="#ffcd00"/></svg><svg class="rounded-sm ring-1 ring-white/20" viewBox="0 0 30 20" width="36" height="24" role="img" aria-label="Torres Strait Islander flag"><rect width="30" height="20" fill="#0072ce"/><rect width="30" height="3.4" fill="#00a651"/><rect y="16.6" width="30" height="3.4" fill="#00a651"/><rect y="3.4" width="30" height=".6" fill="#000"/><rect y="16" width="30" height=".6" fill="#000"/><path d="M10.3 5.2Q15 7 19.7 5.2L21.4 9.3Q20.1 9.8 19.7 11Q17.5 10.1 15 10.7Q12.5 10.1 10.3 11Q9.9 9.8 8.6 9.3Z" fill="#fff"/><path d="M15.00 11.80 L15.50 13.21 L17.00 13.25 L15.81 14.16 L16.23 15.60 L15.00 14.75 L13.77 15.60 L14.19 14.16 L13.00 13.25 L14.50 13.21Z" fill="#fff"/></svg></div>
    <p class="text-sm leading-relaxed">Infogentechnix acknowledges the Traditional Custodians of the lands on which we live and work, including the Burramattagal people of the Dharug Nation in Parramatta. We pay our respects to Elders past and present, and extend that respect to all Aboriginal and Torres Strait Islander peoples.</p>
  </section>

  <div class="border-t border-purple-800 mt-8 pt-8 text-center text-sm">
    <p>&copy; <span id="year"></span> Infogentechnix. All rights reserved.</p>
  </div>
</div>
`;

function injectLayout() {
  // Inject Header
  const headerPlaceholder = document.getElementById('header-placeholder');
  if (headerPlaceholder) {
    headerPlaceholder.className = "bg-white shadow-sm sticky top-0 z-50";
    headerPlaceholder.innerHTML = HEADER_HTML;
    initHeaderInteractivity();
  }

  // Inject Footer
  const footerPlaceholder = document.getElementById('footer-placeholder');
  if (footerPlaceholder) {
    footerPlaceholder.className = "bg-purple-950 text-purple-200";
    footerPlaceholder.innerHTML = FOOTER_HTML;
    document.getElementById('year').textContent = new Date().getFullYear();
  }

  // Initialize Lucide icons
  if (window.lucide) {
    window.lucide.createIcons();
  }

  // Inject Favicon
  const favicon = document.createElement('link');
  favicon.rel = 'icon';
  favicon.type = 'image/png';
  favicon.href = 'assets/962996a52c5c80be9fa0e78516709fd58031e489.png';
  document.head.appendChild(favicon);
}

function initHeaderInteractivity() {
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const mobileMenu = document.getElementById('mobile-menu');
  const mobileServicesBtn = document.getElementById('mobile-services-btn');
  const mobileServicesMenu = document.getElementById('mobile-services-menu');
  const mobileServicesIcon = document.getElementById('mobile-services-icon');

  if (mobileMenuBtn && mobileMenu) {
    mobileMenuBtn.addEventListener('click', () => {
      const isOpen = !mobileMenu.classList.toggle('hidden');
      mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
      mobileMenuBtn.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
      // Update icon if needed, but simple toggle is fine
      // Re-run createIcons for any newly visible icons if necessary, but here they are just hidden with CSS
    });
  }

  if (mobileServicesBtn && mobileServicesMenu) {
    mobileServicesBtn.addEventListener('click', () => {
      mobileServicesMenu.classList.toggle('hidden');
      mobileServicesIcon.classList.toggle('rotate-180');
    });
  }
}

document.addEventListener('DOMContentLoaded', injectLayout);
